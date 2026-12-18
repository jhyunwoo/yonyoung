import type { ApiActivity, ApiExhibition, ApiSiteSettings } from "@yonyoung/contracts";
import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";

/**
 * 홈 히어로에 실제로 그릴 것.
 * - latest_exhibition: 가장 최근 전시(`pickFeaturedPublicExhibition`). 전시가 하나도 없으면 null
 * - exhibition: 사이트 설정에서 고른 전시들 중 지금 불러온 것(설정 순서대로, 하나 이상)
 * - activity: 사이트 설정에서 고른 활동
 * - graduation_snap: 졸업스냅 프로젝트
 */
export type PublicHomeHero =
  | { type: "latest_exhibition"; exhibition: ApiExhibition | null }
  | { type: "exhibition"; exhibitions: ApiExhibition[] }
  | { type: "activity"; activity: ApiActivity }
  | { type: "graduation_snap"; graduationSnap: ApiGraduationSnap };

/**
 * 사이트 설정의 히어로 선택과 불러온 대상으로 히어로를 정한다.
 * 고른 전시 중 불러오지 못한 것(삭제·비공개·조회 실패)은 건너뛰고, 고른 전시·활동이
 * 하나도 남지 않으면 가장 최근 전시로 대신한다.
 */
export const resolvePublicHomeHero = (input: {
  settings: Pick<
    ApiSiteSettings,
    "homeHeroType" | "homeHeroTargetId" | "homeHeroExhibitionIds"
  >;
  latestExhibition: ApiExhibition | null;
  /** 고른 전시 중 불러온 것(순서 무관). 설정의 id 순서로 다시 줄 세운다. */
  targetExhibitions: ApiExhibition[];
  targetActivity: ApiActivity | null;
  graduationSnap: ApiGraduationSnap | null;
}): PublicHomeHero => {
  const { homeHeroType, homeHeroTargetId, homeHeroExhibitionIds } = input.settings;

  if (homeHeroType === "exhibition") {
    const exhibitions = homeHeroExhibitionIds.flatMap(
      (id) => input.targetExhibitions.find((exhibition) => exhibition.id === id) ?? [],
    );
    if (exhibitions.length > 0) {
      return { type: "exhibition", exhibitions };
    }
  }
  if (
    homeHeroType === "activity" &&
    input.targetActivity &&
    input.targetActivity.id === homeHeroTargetId
  ) {
    return { type: "activity", activity: input.targetActivity };
  }
  if (homeHeroType === "graduation_snap" && input.graduationSnap) {
    return { type: "graduation_snap", graduationSnap: input.graduationSnap };
  }

  return { type: "latest_exhibition", exhibition: input.latestExhibition };
};
