import { describe, expect, it } from "vitest";
import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { resolvePublicHomeHero } from "@/features/public/model/home-hero";

const exhibition = (id: string) => ({ id, title: `전시 ${id}` }) as ApiExhibition;
const activity = (id: string) => ({ id, title: `활동 ${id}` }) as ApiActivity;

const LATEST = exhibition("latest");

type HeroSettings = Parameters<typeof resolvePublicHomeHero>[0]["settings"];

const resolve = (
  // 직접 고르기 목록은 custom 일 때만 채운다.
  settings: Omit<HeroSettings, "homeHeroItems"> & Partial<HeroSettings>,
  targets: Partial<Parameters<typeof resolvePublicHomeHero>[0]> = {},
) =>
  resolvePublicHomeHero({
    settings: { homeHeroItems: [], ...settings },
    latestExhibition: LATEST,
    targetExhibitions: [],
    targetActivities: [],
    graduationSnap: null,
    ...targets,
  });

describe("resolvePublicHomeHero", () => {
  it("기본 설정이면 가장 최근 전시를 그린다", () => {
    expect(
      resolve({
        homeHeroType: "latest_exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
      }),
    ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
  });

  it("고른 전시·활동·졸업스냅을 그린다", () => {
    expect(
      resolve(
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: ["e1"],
        },
        { targetExhibitions: [exhibition("e1")] },
      ),
    ).toEqual({ type: "exhibition", exhibitions: [exhibition("e1")] });
    expect(
      resolve(
        { homeHeroType: "activity", homeHeroTargetId: "a1", homeHeroExhibitionIds: [] },
        { targetActivities: [activity("a1")] },
      ),
    ).toEqual({ type: "activity", activity: activity("a1") });
    expect(
      resolve(
        {
          homeHeroType: "graduation_snap",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
        },
        { graduationSnap: DEFAULT_GRADUATION_SNAP },
      ),
    ).toEqual({ type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP });
  });

  it("고른 전시 여러 개를 설정한 순서대로 그린다", () => {
    expect(
      resolve(
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: ["e2", "e3", "e1"],
        },
        // 불러온 순서와 상관없이 설정의 순서를 따른다.
        { targetExhibitions: [exhibition("e1"), exhibition("e2"), exhibition("e3")] },
      ),
    ).toEqual({
      type: "exhibition",
      exhibitions: [exhibition("e2"), exhibition("e3"), exhibition("e1")],
    });
  });

  it("고른 전시 중 불러오지 못한 것은 건너뛴다", () => {
    expect(
      resolve(
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: ["e1", "gone", "e3"],
        },
        { targetExhibitions: [exhibition("e3"), exhibition("e1")] },
      ),
    ).toEqual({ type: "exhibition", exhibitions: [exhibition("e1"), exhibition("e3")] });
  });

  it("고른 전시·활동이 이제 없으면 가장 최근 전시로 대신한다", () => {
    expect(
      resolve({
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: ["gone-1", "gone-2"],
      }),
    ).toEqual({
      type: "latest_exhibition",
      exhibition: LATEST,
    });
    expect(
      resolve({
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
      }),
    ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
    expect(
      resolve({
        homeHeroType: "activity",
        homeHeroTargetId: "gone",
        homeHeroExhibitionIds: [],
      }),
    ).toEqual({
      type: "latest_exhibition",
      exhibition: LATEST,
    });
  });

  it("불러온 대상이 설정의 id와 다르면 쓰지 않는다", () => {
    expect(
      resolve(
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: ["e1"],
        },
        { targetExhibitions: [exhibition("e2")] },
      ),
    ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
  });

  it("전시가 하나도 없으면 최근 전시 자리를 null로 둔다", () => {
    expect(
      resolvePublicHomeHero({
        settings: {
          homeHeroType: "activity",
          homeHeroTargetId: "gone",
          homeHeroExhibitionIds: [],
          homeHeroItems: [],
        },
        latestExhibition: null,
        targetExhibitions: [],
        targetActivities: [],
        graduationSnap: null,
      }),
    ).toEqual({ type: "latest_exhibition", exhibition: null });
  });

  describe("직접 고르기(custom)", () => {
    const custom = (homeHeroItems: HeroSettings["homeHeroItems"]) => ({
      homeHeroType: "custom" as const,
      homeHeroTargetId: null,
      homeHeroExhibitionIds: [],
      homeHeroItems,
    });

    it("섞어 고른 전시·활동·졸업스냅을 설정한 순서대로 그린다", () => {
      expect(
        resolve(
          custom([
            { type: "activity", id: "a1" },
            { type: "graduation_snap" },
            { type: "exhibition", id: "e2" },
            { type: "exhibition", id: "e1" },
          ]),
          // 불러온 순서와 상관없이 설정의 순서를 따른다.
          {
            targetExhibitions: [exhibition("e1"), exhibition("e2")],
            targetActivities: [activity("a1")],
            graduationSnap: DEFAULT_GRADUATION_SNAP,
          },
        ),
      ).toEqual({
        type: "custom",
        items: [
          { type: "activity", activity: activity("a1") },
          { type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP },
          { type: "exhibition", exhibition: exhibition("e2") },
          { type: "exhibition", exhibition: exhibition("e1") },
        ],
      });
    });

    it("불러오지 못한 전시·활동·졸업스냅은 건너뛴다", () => {
      expect(
        resolve(
          custom([
            { type: "exhibition", id: "gone" },
            { type: "activity", id: "a1" },
            { type: "graduation_snap" },
            { type: "activity", id: "gone" },
            { type: "exhibition", id: "e1" },
          ]),
          {
            targetExhibitions: [exhibition("e1")],
            targetActivities: [activity("a1")],
            graduationSnap: null,
          },
        ),
      ).toEqual({
        type: "custom",
        items: [
          { type: "activity", activity: activity("a1") },
          { type: "exhibition", exhibition: exhibition("e1") },
        ],
      });
    });

    it("하나만 남아도 직접 고르기로 그린다", () => {
      expect(
        resolve(custom([{ type: "graduation_snap" }]), {
          graduationSnap: DEFAULT_GRADUATION_SNAP,
        }),
      ).toEqual({
        type: "custom",
        items: [{ type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP }],
      });
    });

    it("하나도 남지 않거나 목록이 비었으면 가장 최근 전시로 대신한다", () => {
      expect(
        resolve(
          custom([
            { type: "exhibition", id: "gone" },
            { type: "activity", id: "gone" },
            { type: "graduation_snap" },
          ]),
        ),
      ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
      expect(resolve(custom([]))).toEqual({
        type: "latest_exhibition",
        exhibition: LATEST,
      });
    });

    it("다른 종류이면 직접 고르기 목록을 보지 않는다", () => {
      expect(
        resolve(
          {
            homeHeroType: "latest_exhibition",
            homeHeroTargetId: null,
            homeHeroExhibitionIds: [],
            homeHeroItems: [{ type: "exhibition", id: "e1" }],
          },
          { targetExhibitions: [exhibition("e1")] },
        ),
      ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
    });
  });
});
