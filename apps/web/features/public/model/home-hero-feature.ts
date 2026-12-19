import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import type {
  ApiGraduationSnap,
  ApiGraduationSnapImage,
} from "@yonyoung/contracts/graduation-snap";
import type { ImageDimensions } from "@/features/media/model/parse-image-dimensions";
import type { PublicHomeHero } from "@/features/public/model/home-hero";
import { formatGraduationSnapPeriod } from "@/features/public/model/graduation-snap";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";

/**
 * 홈 히어로 한 장이 필요로 하는 것의 전부. 레이아웃(hero-showcase.tsx)은 이 모양만 안다.
 *
 * - cover : 화면을 덮는 가로 크롭(활동 사진처럼 가로로 찍은 사진)
 * - poster: 사진 전체를 글 옆에 둔다. 전시 포스터·졸업스냅 포스터는 세로라 cover 로 덮으면
 *           가운데 가는 띠만 남는다.
 */
export type HeroFeature = {
  href: string;
  /** 사진이 없으면 null — 사진 자리에 "준비 중"을 둔다(졸업스냅 포스터·대표 사진이 모두 빈 경우) */
  imageUrl: string | null;
  imageAlt: string;
  /** 사진 위(옆) 작은 대문자 라벨 */
  eyebrow: string;
  title: string;
  /** 제목 아래 한 줄 (기간 · 장소 등) */
  meta: string | null;
  layout: "cover" | "poster";
  /** poster 프레임 비율(가로/세로). 원본 크기를 모르면 null — 레이아웃이 2:3 으로 잡는다 */
  aspectRatio: number | null;
  /** e2e 가 대상별로 찾는 data-testid */
  testIds: { link: string; image: string; meta: string };
};

const toExhibitionFeature = (
  exhibition: ApiExhibition,
  posterDimensions: ImageDimensions | null,
): HeroFeature => ({
  href: `/archive/exhibitions/${exhibition.id}`,
  imageUrl: exhibition.coverImageUrl,
  imageAlt: exhibition.title,
  eyebrow: "Exhibition",
  title: exhibition.title,
  meta: `${formatKoreanDateRange(exhibition.startDate, exhibition.endDate)} · ${exhibition.place}`,
  // 전시 대표 이미지는 포스터라 가로여도 덮어 자르지 않는다. 원본 크기는 저장하지 않으므로
  // 서버가 읽어 넘긴 크기로 틀 비율을 맞추고, 읽지 못했으면 null(레이아웃이 2:3 으로 잡는다).
  layout: "poster",
  aspectRatio: posterDimensions ? posterDimensions.width / posterDimensions.height : null,
  testIds: {
    link: `home-hero-exhibition-card-${exhibition.id}`,
    image: "home-hero-exhibition-image",
    meta: "home-hero-exhibition-meta",
  },
});

const toActivityFeature = (activity: ApiActivity): HeroFeature => ({
  href: `/archive/records/${activity.id}`,
  imageUrl: activity.coverImageUrl,
  imageAlt: activity.title,
  eyebrow: "Activity",
  title: activity.title,
  meta: formatKoreanDateRange(activity.startDate, activity.endDate),
  // 활동 대표 사진은 가로 사진이 기본(3:2)이다. 원본 크기를 저장하지 않으므로 종류로 정한다.
  layout: "cover",
  aspectRatio: null,
  testIds: {
    link: `home-hero-activity-feature-${activity.id}`,
    image: "home-hero-activity-image",
    meta: "home-hero-activity-meta",
  },
});

const readAspectRatio = (image: ApiGraduationSnapImage): number | null =>
  image.width && image.height ? image.width / image.height : null;

const toGraduationSnapFeature = (snap: ApiGraduationSnap): HeroFeature => {
  // 포스터가 없으면 포트폴리오 대표 사진으로 대신한다.
  const image = snap.posterImage ?? snap.featureImage;
  const aspectRatio = image ? readAspectRatio(image) : null;

  return {
    href: "/about/graduation-snap",
    imageUrl: image?.imageUrl ?? null,
    imageAlt: snap.posterImage ? `${snap.title} 포스터` : snap.title,
    eyebrow: "Graduation Snap",
    title: snap.title,
    meta: `신청 기간 ${formatGraduationSnapPeriod(snap.applyStartDate, snap.applyEndDate)}`,
    // 졸업스냅 사진은 원본 크기가 있다. 가로로 넓은 사진일 때만 화면을 덮고, 그 밖(세로·정사각·
    // 크기 모름)은 포스터처럼 전체를 보여 준다.
    layout: aspectRatio !== null && aspectRatio > 1 ? "cover" : "poster",
    aspectRatio,
    testIds: {
      link: "home-hero-graduation-snap",
      image: "home-hero-graduation-snap-image",
      meta: "home-hero-graduation-snap-meta",
    },
  };
};

/**
 * 히어로가 보여 줄 전시들(포스터 크기를 읽을 대상), 그리는 순서대로. 전시가 없으면 빈 목록.
 * 직접 고르기는 섞인 장 중 전시만 골라 낸다.
 */
export const getHeroExhibitions = (hero: PublicHomeHero): ApiExhibition[] => {
  switch (hero.type) {
    case "latest_exhibition":
      return hero.exhibition ? [hero.exhibition] : [];
    case "exhibition":
      return hero.exhibitions;
    case "custom":
      return hero.items.flatMap((item) =>
        item.type === "exhibition" ? [item.exhibition] : [],
      );
    default:
      return [];
  }
};

/**
 * 사이트 설정으로 고른 히어로를 그릴 모양으로 바꾼다. 고른 것이 여럿이면 여러 장(차례로 넘긴다),
 * 보여 줄 전시가 하나도 없으면 빈 목록.
 * `exhibitionPosterDimensions` 는 `getHeroExhibitions` 순서대로 읽은 포스터 원본 크기(모르면 null)다.
 */
export const toHeroFeatures = (
  hero: PublicHomeHero,
  exhibitionPosterDimensions: ReadonlyArray<ImageDimensions | null> = [],
): HeroFeature[] => {
  switch (hero.type) {
    case "latest_exhibition":
    case "exhibition":
      return getHeroExhibitions(hero).map((exhibition, index) =>
        toExhibitionFeature(exhibition, exhibitionPosterDimensions[index] ?? null),
      );
    case "activity":
      return [toActivityFeature(hero.activity)];
    case "graduation_snap":
      return [toGraduationSnapFeature(hero.graduationSnap)];
    case "custom": {
      // 포스터 크기는 전시 장에만 있으므로 전시 장의 차례로 짝짓는다.
      let exhibitionIndex = 0;
      return hero.items.map((item) => {
        switch (item.type) {
          case "exhibition":
            return toExhibitionFeature(
              item.exhibition,
              exhibitionPosterDimensions[exhibitionIndex++] ?? null,
            );
          case "activity":
            return toActivityFeature(item.activity);
          case "graduation_snap":
            return toGraduationSnapFeature(item.graduationSnap);
        }
      });
    }
  }
};
