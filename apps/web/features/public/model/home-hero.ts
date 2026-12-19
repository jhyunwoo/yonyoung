import type { ApiActivity, ApiExhibition, ApiSiteSettings } from "@yonyoung/contracts";
import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";

/**
 * 홈 히어로에 실제로 그릴 것.
 * - latest_exhibition: 가장 최근 전시(`pickFeaturedPublicExhibition`). 전시가 하나도 없으면 null
 * - exhibition: 사이트 설정에서 고른 전시들 중 지금 불러온 것(설정 순서대로, 하나 이상)
 * - activity: 사이트 설정에서 고른 활동
 * - graduation_snap: 졸업스냅 프로젝트
 * - custom: 직접 고른 전시·활동·졸업스냅 중 지금 불러온 것(설정 순서대로, 하나 이상)
 */
export type PublicHomeHero =
  | { type: "latest_exhibition"; exhibition: ApiExhibition | null }
  | { type: "exhibition"; exhibitions: ApiExhibition[] }
  | { type: "activity"; activity: ApiActivity }
  | { type: "graduation_snap"; graduationSnap: ApiGraduationSnap }
  | { type: "custom"; items: PublicHomeHeroItem[] };

/** 직접 고르기(custom) 히어로의 한 장 */
export type PublicHomeHeroItem =
  | { type: "exhibition"; exhibition: ApiExhibition }
  | { type: "activity"; activity: ApiActivity }
  | { type: "graduation_snap"; graduationSnap: ApiGraduationSnap };

/**
 * 사이트 설정의 히어로 선택과 불러온 대상으로 히어로를 정한다.
 * 고른 전시·활동 중 불러오지 못한 것(삭제·비공개·조회 실패)과 null 로 넘어온 졸업스냅은
 * 건너뛰고, 고른 것이 하나도 남지 않으면 가장 최근 전시로 대신한다. (공개 읽기는 졸업스냅
 * 조회에 실패해도 기본 내용을 돌려주므로, 그때는 기본 내용의 장이 그려진다.)
 */
export const resolvePublicHomeHero = (input: {
  settings: Pick<
    ApiSiteSettings,
    "homeHeroType" | "homeHeroTargetId" | "homeHeroExhibitionIds" | "homeHeroItems"
  >;
  latestExhibition: ApiExhibition | null;
  /** 고른 전시(전시 목록 · 직접 고르기 목록) 중 불러온 것(순서 무관). 설정 순서로 다시 줄 세운다. */
  targetExhibitions: ApiExhibition[];
  /** 고른 활동(활동 하나 · 직접 고르기 목록) 중 불러온 것(순서 무관) */
  targetActivities: ApiActivity[];
  graduationSnap: ApiGraduationSnap | null;
}): PublicHomeHero => {
  const { homeHeroType, homeHeroTargetId, homeHeroExhibitionIds, homeHeroItems } =
    input.settings;
  const findExhibition = (id: string) =>
    input.targetExhibitions.find((exhibition) => exhibition.id === id);
  const findActivity = (id: string | null) =>
    input.targetActivities.find((activity) => activity.id === id);

  if (homeHeroType === "custom") {
    const items = homeHeroItems.flatMap((item): PublicHomeHeroItem[] => {
      switch (item.type) {
        case "exhibition": {
          const exhibition = findExhibition(item.id);
          return exhibition ? [{ type: "exhibition", exhibition }] : [];
        }
        case "activity": {
          const activity = findActivity(item.id);
          return activity ? [{ type: "activity", activity }] : [];
        }
        case "graduation_snap":
          return input.graduationSnap
            ? [{ type: "graduation_snap", graduationSnap: input.graduationSnap }]
            : [];
      }
    });
    if (items.length > 0) {
      return { type: "custom", items };
    }
  }

  if (homeHeroType === "exhibition") {
    const exhibitions = homeHeroExhibitionIds.flatMap((id) => findExhibition(id) ?? []);
    if (exhibitions.length > 0) {
      return { type: "exhibition", exhibitions };
    }
  }
  const targetActivity = homeHeroType === "activity" && findActivity(homeHeroTargetId);
  if (targetActivity) {
    return { type: "activity", activity: targetActivity };
  }
  if (homeHeroType === "graduation_snap" && input.graduationSnap) {
    return { type: "graduation_snap", graduationSnap: input.graduationSnap };
  }

  return { type: "latest_exhibition", exhibition: input.latestExhibition };
};
