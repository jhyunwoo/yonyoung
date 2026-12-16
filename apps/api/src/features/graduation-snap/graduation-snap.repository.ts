import { and, eq } from "drizzle-orm";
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
import type {
  DataService,
  GraduationSnapEntity,
  GraduationSnapUpdate,
} from "../../lib/services/types";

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
    version: row.version,
  };
};

/** 엔티티 필드 이름이 곧 컬럼 이름이다. 목록·이미지는 JSON 문자열로 바꾼다(version 제외). */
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
     * 저장된 version 이 expectedVersion 과 같을 때만 전달된 항목을 저장하고 version 을 1 올린다.
     *
     * 직전 조회 → 조건부 쓰기 → 직후 조회를 D1 batch(한 트랜잭션) 하나로 묶는다. 같은 트랜잭션의
     * 직전 version 이 expectedVersion 과 다르면 쓰기도 적용되지 않았으므로 충돌이다. 옛 폼으로
     * 저장하면 그사이 다른 관리자가 올린 사진을 "지운 사진"으로 보고 R2에서 지우게 되므로,
     * 충돌이면 아무것도 바꾸지 않고 알린다.
     */
    async updateGraduationSnap(
      input: GraduationSnapUpdate,
      expectedVersion: number,
    ): ReturnType<DataService["updateGraduationSnap"]> {
      // 행이 없을 때(expectedVersion 0) 편집자가 본 것은 기본 내용이므로 그 위에 입력을 얹어 넣는다.
      const nextColumns = toGraduationSnapColumns({
        ...structuredClone(DEFAULT_GRADUATION_SNAP),
        ...input,
      });
      const inputKeys = (
        Object.keys(input) as (keyof GraduationSnapUpdate)[]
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

      const write =
        expectedVersion === 0
          ? db
              .insert(graduationSnapContent)
              .values({
                id: GRADUATION_SNAP_SINGLETON_ID,
                ...nextColumns,
                version: 1,
              })
              // 이미 누가 저장했으면(행이 있으면) 넣지 않는다.
              .onConflictDoNothing({ target: graduationSnapContent.id })
          : db
              .update(graduationSnapContent)
              // 전달된 항목만 갱신한다. 읽은 값 전체를 되쓰면 다른 항목까지 옛 값으로 덮어쓴다.
              .set({
                ...changedColumns,
                version: expectedVersion + 1,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(graduationSnapContent.id, GRADUATION_SNAP_SINGLETON_ID),
                  eq(graduationSnapContent.version, expectedVersion),
                ),
              );

      const [beforeRows, , afterRows] = await db.batch([
        selectRow(),
        write,
        selectRow(),
      ]);

      const previous = toGraduationSnapEntity(beforeRows[0] ?? null);
      if (previous.version !== expectedVersion) {
        return { status: "conflict" };
      }

      const content = toGraduationSnapEntity(afterRows[0] ?? null);
      const previousColumns = toGraduationSnapColumns(previous);
      const contentColumns = toGraduationSnapColumns(content);
      return {
        status: "saved",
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
