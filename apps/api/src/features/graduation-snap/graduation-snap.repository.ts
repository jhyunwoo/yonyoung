import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  DEFAULT_GRADUATION_SNAP,
  apiGraduationSnapDeliveryStepSchema,
  apiGraduationSnapImageSchema,
  apiGraduationSnapNoticeSchema,
  apiGraduationSnapPackageSchema,
} from "@yonyoung/contracts/graduation-snap";
import type createDB from "../../lib/db";
import { graduationSnapContent } from "../../platform/db/schema";
import type { GraduationSnapEntity } from "../../lib/services/types";

type Database = ReturnType<typeof createDB>;
type GraduationSnapRow = typeof graduationSnapContent.$inferSelect;
type GraduationSnapImage = GraduationSnapEntity["portfolioImages"][number];

// 졸업스냅 내용은 행이 하나뿐인 싱글턴 테이블이다.
const GRADUATION_SNAP_SINGLETON_ID = "default";

/**
 * JSON 컬럼을 읽는다. 저장할 때 이미 검증하므로 깨진 값은 있을 수 없지만, 그래도 해석하지
 * 못하면 페이지 전체를 실패시키지 않고 그 항목만 기본값으로 둔다.
 */
const parseJsonColumn = <T>(
  value: string | null,
  schema: z.ZodType<T>,
  fallback: T,
): T => {
  if (value === null) {
    return fallback;
  }

  try {
    const parsed = schema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
};

const nullableImageSchema = apiGraduationSnapImageSchema.nullable();

// 원본 픽셀 크기가 없는 입력(측정 실패)은 null로 저장한다.
const toStoredImage = (image: {
  imageUrl: string;
  width?: number | null;
  height?: number | null;
}): GraduationSnapImage => ({
  imageUrl: image.imageUrl,
  width: image.width ?? null,
  height: image.height ?? null,
});

const toGraduationSnapEntity = (
  row: GraduationSnapRow | null,
): GraduationSnapEntity => {
  if (!row) {
    return structuredClone(DEFAULT_GRADUATION_SNAP);
  }

  return {
    title: row.title,
    intro: row.intro,
    applyStartDate: row.applyStartDate,
    applyEndDate: row.applyEndDate,
    shootStartDate: row.shootStartDate,
    shootEndDate: row.shootEndDate,
    applyUrl: row.applyUrl,
    applyButtonLabel: row.applyButtonLabel,
    contactUrl: row.contactUrl,
    posterImage: parseJsonColumn(row.posterImage, nullableImageSchema, null),
    featureImage: parseJsonColumn(row.featureImage, nullableImageSchema, null),
    credit: row.credit,
    packages: parseJsonColumn(
      row.packages,
      z.array(apiGraduationSnapPackageSchema),
      [],
    ),
    deliverySteps: parseJsonColumn(
      row.deliverySteps,
      z.array(apiGraduationSnapDeliveryStepSchema),
      [],
    ),
    deliveryNoteTitle: row.deliveryNoteTitle,
    deliveryNoteBody: row.deliveryNoteBody,
    noticeTitle: row.noticeTitle,
    notices: parseJsonColumn(
      row.notices,
      z.array(apiGraduationSnapNoticeSchema),
      [],
    ),
    closingTitle: row.closingTitle,
    closingText: row.closingText,
    portfolioDescription: row.portfolioDescription,
    portfolioClosingTitle: row.portfolioClosingTitle,
    portfolioImages: parseJsonColumn(
      row.portfolioImages,
      z.array(apiGraduationSnapImageSchema),
      [],
    ),
  };
};

/** 엔티티 필드 이름이 곧 컬럼 이름이다. 목록·이미지는 JSON 문자열로 바꾼다. */
const toGraduationSnapColumns = (content: GraduationSnapEntity) => ({
  title: content.title,
  intro: content.intro,
  applyStartDate: content.applyStartDate,
  applyEndDate: content.applyEndDate,
  shootStartDate: content.shootStartDate,
  shootEndDate: content.shootEndDate,
  applyUrl: content.applyUrl,
  applyButtonLabel: content.applyButtonLabel,
  contactUrl: content.contactUrl,
  posterImage: content.posterImage
    ? JSON.stringify(toStoredImage(content.posterImage))
    : null,
  featureImage: content.featureImage
    ? JSON.stringify(toStoredImage(content.featureImage))
    : null,
  credit: content.credit,
  packages: JSON.stringify(
    content.packages.map((item) => ({
      name: item.name,
      badge: item.badge,
      price: item.price,
      details: item.details.map((detail) => ({
        label: detail.label,
        value: detail.value,
      })),
    })),
  ),
  deliverySteps: JSON.stringify(
    content.deliverySteps.map((step) => ({
      title: step.title,
      body: step.body,
    })),
  ),
  deliveryNoteTitle: content.deliveryNoteTitle,
  deliveryNoteBody: content.deliveryNoteBody,
  noticeTitle: content.noticeTitle,
  notices: JSON.stringify(
    content.notices.map((notice) => ({
      title: notice.title,
      bodyHtml: notice.bodyHtml,
    })),
  ),
  closingTitle: content.closingTitle,
  closingText: content.closingText,
  portfolioDescription: content.portfolioDescription,
  portfolioClosingTitle: content.portfolioClosingTitle,
  portfolioImages: JSON.stringify(content.portfolioImages.map(toStoredImage)),
});

type GraduationSnapColumns = ReturnType<typeof toGraduationSnapColumns>;

export const createGraduationSnapRepository = (db: Database) => {
  const getGraduationSnap = async (): Promise<GraduationSnapEntity> => {
    const row =
      (await db.query.graduationSnapContent.findFirst({
        where: eq(graduationSnapContent.id, GRADUATION_SNAP_SINGLETON_ID),
      })) ?? null;
    return toGraduationSnapEntity(row);
  };

  return {
    getGraduationSnap,

    /**
     * 전달된 항목만 저장하고, 같은 트랜잭션 안에서 읽은 직전·직후 값과 실제로 바뀐 항목을 돌려준다.
     * 사이트 설정과 같은 방식이다 — 직전 조회 → upsert → 직후 조회를 D1 batch 하나로 묶어,
     * 두 관리자가 동시에 저장해도 감사 로그와 지운 파일 정리가 커밋된 전이와 일치한다.
     */
    async updateGraduationSnap(input: Partial<GraduationSnapEntity>): Promise<{
      content: GraduationSnapEntity;
      previous: GraduationSnapEntity;
      changedFields: (keyof GraduationSnapEntity)[];
    }> {
      // 행이 아직 없을 때 삽입할 기본값을 만들기 위한 조회다(감사 기준으로는 쓰지 않는다).
      const current = await getGraduationSnap();
      const nextColumns = toGraduationSnapColumns({ ...current, ...input });
      const inputKeys = (
        Object.keys(input) as (keyof GraduationSnapEntity)[]
      ).filter((key) => input[key] !== undefined);
      const changedColumns: Partial<GraduationSnapColumns> = Object.fromEntries(
        inputKeys.map((key) => [key, nextColumns[key]]),
      );

      const selectRow = () =>
        db
          .select()
          .from(graduationSnapContent)
          .where(eq(graduationSnapContent.id, GRADUATION_SNAP_SINGLETON_ID))
          .limit(1);

      const [beforeRows, , afterRows] = await db.batch([
        selectRow(),
        db
          .insert(graduationSnapContent)
          .values({ id: GRADUATION_SNAP_SINGLETON_ID, ...nextColumns })
          .onConflictDoUpdate({
            target: graduationSnapContent.id,
            // 전달된 항목만 갱신한다. 읽은 값 전체를 되쓰면 동시에 저장한 다른 항목을 옛 값으로 덮어쓴다.
            set: {
              ...changedColumns,
              updatedAt: new Date(),
            },
          }),
        selectRow(),
      ]);

      const previous = toGraduationSnapEntity(beforeRows[0] ?? null);
      const content = toGraduationSnapEntity(afterRows[0] ?? null);
      const previousColumns = toGraduationSnapColumns(previous);
      const contentColumns = toGraduationSnapColumns(content);
      return {
        content,
        previous,
        changedFields: inputKeys.filter(
          (key) => previousColumns[key] !== contentColumns[key],
        ),
      };
    },
  };
};

export type GraduationSnapRepository = ReturnType<
  typeof createGraduationSnapRepository
>;
