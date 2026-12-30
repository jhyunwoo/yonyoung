import type { ApiActivity } from "@yonyoung/contracts";
import { buildMemberDisplayName } from "@/features/auth/model/display-name";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";
import { daysBetweenInclusive, kstToday } from "@/features/dashboard/model/stats-range";
import { formatKoreanDate } from "@/shared/utils/date-formatters";

const MAX_RECENT_POSTS = 5;

/**
 * 글을 만든 뒤 세부 사진을 이어 올리면 수정 시각도 함께 오른다. 이 시간 안의 변경은 아직 새 글을
 * 올리는 중으로 본다.
 */
const NEW_POST_WINDOW_MS = 60 * 60 * 1000;

/** 활동과 전시가 함께 가진 필드. */
type PostLike = Pick<
  ApiActivity,
  "id" | "title" | "generationId" | "createdAt" | "updatedAt" | "updatedBy"
>;

export type RecentPost = {
  key: string;
  kind: "activity" | "exhibition";
  title: string;
  href: string;
  generationName: string;
  isNew: boolean;
  actorName: string | null;
  updatedAt: number;
};

export const buildRecentPosts = (input: {
  activities: readonly PostLike[];
  exhibitions: readonly PostLike[];
  /** 지금 사용자가 열 수 있는 기수. 다른 기수의 글은 열 수 없으므로 뺀다. */
  generations: readonly Pick<DashboardGenerationOption, "id" | "name" | "path">[];
}): RecentPost[] => {
  const generationById = new Map(input.generations.map((item) => [item.id, item]));
  const toRecentPosts = (
    posts: readonly PostLike[],
    kind: RecentPost["kind"],
    segment: "activities" | "exhibitions",
  ): RecentPost[] =>
    posts.flatMap((post) => {
      const generation = generationById.get(post.generationId);
      if (!generation) {
        return [];
      }
      return {
        key: `${kind}-${post.id}`,
        kind,
        title: post.title,
        href: `${generation.path}/${segment}/${post.id}`,
        generationName: generation.name,
        isNew: post.updatedAt - post.createdAt < NEW_POST_WINDOW_MS,
        actorName: post.updatedBy ? buildMemberDisplayName(post.updatedBy) : null,
        updatedAt: post.updatedAt,
      };
    });

  return [
    ...toRecentPosts(input.activities, "activity", "activities"),
    ...toRecentPosts(input.exhibitions, "exhibition", "exhibitions"),
  ]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_RECENT_POSTS);
};

/** 한국 날짜 기준의 "오늘·어제·N일 전". 일주일이 넘으면 날짜로 쓴다. */
export const formatRecentDay = (timestampMs: number, nowMs: number): string => {
  const daysAgo = daysBetweenInclusive(kstToday(timestampMs), kstToday(nowMs)) - 1;
  if (daysAgo <= 0) {
    return "오늘";
  }
  if (daysAgo === 1) {
    return "어제";
  }
  return daysAgo < 7 ? `${daysAgo}일 전` : formatKoreanDate(timestampMs);
};
