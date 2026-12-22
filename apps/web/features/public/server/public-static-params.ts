import "server-only";
import {
  PLACEHOLDER_PARAM_ID,
  listPublicActivities,
  listPublicExhibitions,
  safeList,
} from "@/features/public/server/public-read-service";

type IdParam = { id: string };

const toIdParams = (ids: string[]): IdParam[] =>
  ids.length > 0 ? ids.map((id) => ({ id })) : [{ id: PLACEHOLDER_PARAM_ID }];

/**
 * 활동 기록 상세(`/archive/records/[id]`)와 그 OG 이미지의 사전 렌더링 대상.
 *
 * 공개 활동은 수십 건 규모라 전부 빌드 시점에 굽는다. 목록에 없는 id로 들어와도
 * Partial Prerendering이 App Shell을 즉시 돌려주고 첫 방문 뒤 캐시에 올린다.
 */
export const generateActivityStaticParams = async (): Promise<IdParam[]> => {
  const activities = await safeList(listPublicActivities, []);
  return toIdParams(activities.map((activity) => activity.id));
};

/** 전시 상세(`/archive/exhibitions/[id]`)와 그 OG 이미지의 사전 렌더링 대상. */
export const generateExhibitionStaticParams = async (): Promise<IdParam[]> => {
  const exhibitions = await safeList(listPublicExhibitions, []);
  return toIdParams(exhibitions.map((exhibition) => exhibition.id));
};
