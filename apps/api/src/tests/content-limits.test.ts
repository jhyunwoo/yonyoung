import { describe, expect, it } from "vitest";
import {
  ApiCreateActivitySchema,
  ApiUpdateActivitySchema,
} from "../features/activities/activity.contract";
import {
  ApiCreateExhibitionSchema,
  ApiUpdateExhibitionSchema,
} from "../features/exhibitions/exhibition.contract";
import {
  ApiCreateLinktreeItemSchema,
  ApiCreateLinktreeSchema,
  ApiUpdateLinktreeItemSchema,
  ApiUpdateLinktreeSchema,
} from "../features/linktree/linktree.contract";

const activity = {
  title: "출사",
  description: "<p>본문</p>",
  startDate: 1,
  endDate: 2,
  coverImageUrl: "https://example.com/cover.jpg",
  generationId: "10000000-0000-4000-8000-000000000001",
};
const exhibition = { ...activity, place: "갤러리" };
const item = { name: "인스타그램", link: "https://example.com" };

// 목록 응답이 모든 행을 그대로 실으므로, 제한이 없으면 긴 행 몇 개로 공개 목록이 멈춘다.
describe("콘텐츠 글자 수 제한", () => {
  it.each([
    ["활동 생성 title", ApiCreateActivitySchema, activity, "title"],
    ["활동 수정 title", ApiUpdateActivitySchema, {}, "title"],
    ["전시 생성 title", ApiCreateExhibitionSchema, exhibition, "title"],
    ["전시 수정 title", ApiUpdateExhibitionSchema, {}, "title"],
    ["전시 생성 place", ApiCreateExhibitionSchema, exhibition, "place"],
    ["전시 수정 place", ApiUpdateExhibitionSchema, {}, "place"],
    ["링크트리 생성 name", ApiCreateLinktreeSchema, {}, "name"],
    ["링크트리 수정 name", ApiUpdateLinktreeSchema, {}, "name"],
    ["링크 생성 name", ApiCreateLinktreeItemSchema, item, "name"],
    ["링크 수정 name", ApiUpdateLinktreeItemSchema, {}, "name"],
  ])("%s: 200자까지만 받는다", (_label, schema, base, field) => {
    const parse = (length: number) =>
      schema.safeParse({ ...base, [field]: "가".repeat(length) }).success;

    expect(parse(200)).toBe(true);
    expect(parse(201)).toBe(false);
  });
});
