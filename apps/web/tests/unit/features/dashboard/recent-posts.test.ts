import { describe, expect, it } from "vitest";
import {
  buildRecentPosts,
  formatRecentDay,
} from "@/features/dashboard/model/recent-posts";

const kst = (value: string): number => Date.parse(`${value}+09:00`);
const MINUTE = 60_000;
const CREATED = kst("2026-12-01T12:00:00");

const GENERATIONS = [
  { id: "gen-58", name: "58기", path: "/dashboard/58" },
  { id: "gen-59", name: "59기", path: "/dashboard/59" },
];

const ACTOR = {
  id: "user-1",
  name: null,
  familyName: "김",
  givenName: "연영",
  role: "manager",
};

const post = (
  id: string,
  updatedAt: number,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  title: `글 ${id}`,
  generationId: "gen-59",
  createdAt: CREATED,
  updatedAt,
  updatedBy: ACTOR,
  ...overrides,
});

const build = (
  activities: ReturnType<typeof post>[],
  exhibitions: ReturnType<typeof post>[],
) => buildRecentPosts({ activities, exhibitions, generations: GENERATIONS });

describe("buildRecentPosts", () => {
  it("활동과 전시를 마지막 수정이 늦은 순으로 섞어 5개까지 보여 준다", () => {
    const posts = build(
      [1, 3, 5].map((n) => post(`a${n}`, CREATED + n * 1000)),
      [2, 4, 6].map((n) => post(`e${n}`, CREATED + n * 1000)),
    );

    expect(posts.map((item) => item.title)).toEqual([
      "글 e6",
      "글 a5",
      "글 e4",
      "글 a3",
      "글 e2",
    ]);
  });

  it("종류에 맞는 상세 주소와 기수 이름, 올린 사람을 담는다", () => {
    const [exhibition, activity] = build(
      [post("a", CREATED, { generationId: "gen-58" })],
      [post("e", CREATED + 1)],
    );

    expect(exhibition).toMatchObject({
      kind: "exhibition",
      href: "/dashboard/59/exhibitions/e",
      generationName: "59기",
      actorName: "김연영",
    });
    expect(activity).toMatchObject({
      kind: "activity",
      href: "/dashboard/58/activities/a",
      generationName: "58기",
    });
  });

  it("열 수 없는 기수의 글은 뺀다", () => {
    expect(build([post("a", CREATED, { generationId: "gen-1" })], [])).toEqual([]);
  });

  // 글을 만든 직후 세부 사진을 이어 올리면 수정 시각도 함께 오른다.
  it("새 글에 사진을 이어 올린 것은 새 글로, 나중에 고친 것은 수정으로 본다", () => {
    const posts = build(
      [post("edited", CREATED + 61 * MINUTE), post("uploading", CREATED + 59 * MINUTE)],
      [],
    );

    expect(posts.map((item) => item.isNew)).toEqual([false, true]);
  });

  it("누가 고쳤는지 모르면 이름을 비워 둔다", () => {
    expect(build([post("a", CREATED, { updatedBy: null })], [])[0]?.actorName).toBeNull();
  });
});

describe("formatRecentDay", () => {
  const now = kst("2026-12-30T00:30:00");

  it.each([
    [kst("2026-12-30T00:10:00"), "오늘"],
    [kst("2026-12-29T23:50:00"), "어제"],
    [kst("2026-12-24T12:00:00"), "6일 전"],
    [kst("2026-12-23T12:00:00"), "2026년 12월 23일"],
  ])("한국 날짜 기준으로 %i을 %s로 쓴다", (timestamp, expected) => {
    expect(formatRecentDay(timestamp, now)).toBe(expected);
  });
});
