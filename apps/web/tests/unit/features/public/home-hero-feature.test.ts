import { describe, expect, it } from "vitest";
import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import {
  getHeroExhibitions,
  toHeroFeatures,
} from "@/features/public/model/home-hero-feature";
import type { PublicHomeHero } from "@/features/public/model/home-hero";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";

const START = Date.parse("2026-05-01T12:00:00+09:00");
const END = Date.parse("2026-05-07T12:00:00+09:00");

const exhibition = {
  id: "e1",
  title: "정기 사진전",
  coverImageUrl: "https://storage.yonyoung.moveto.kr/exhibitions/e1.jpg",
  startDate: START,
  endDate: END,
  place: "학생회관",
} as ApiExhibition;

const exhibition2 = {
  ...exhibition,
  id: "e2",
  title: "졸업 사진전",
  coverImageUrl: "https://storage.yonyoung.moveto.kr/exhibitions/e2.jpg",
} as ApiExhibition;

/** 전시 하나를 그리는 히어로(최근 전시 · 고른 전시 하나) */
const EXHIBITION_HEROES: PublicHomeHero[] = [
  { type: "latest_exhibition", exhibition },
  { type: "exhibition", exhibitions: [exhibition] },
];

/** 한 장만 그리는 히어로의 그 한 장 */
const toHeroFeature = (...args: Parameters<typeof toHeroFeatures>) => {
  const features = toHeroFeatures(...args);
  expect(features.length).toBeLessThanOrEqual(1);
  return features[0] ?? null;
};

const activity = {
  id: "a1",
  title: "봄 출사",
  coverImageUrl: "https://storage.yonyoung.moveto.kr/activities/a1.jpg",
  startDate: START,
  endDate: END,
} as ApiActivity;

const POSTER = {
  imageUrl: "https://storage.yonyoung.moveto.kr/graduation-snap/poster.jpg",
  width: 800,
  height: 1000,
};
const WIDE_FEATURE = {
  imageUrl: "https://storage.yonyoung.moveto.kr/graduation-snap/feature.jpg",
  width: 1920,
  height: 1080,
};

describe("toHeroFeatures", () => {
  it("전시(최근·고른 전시 모두)는 포스터 전체를 글 옆에 두고 기존 testid 를 쓴다", () => {
    for (const hero of EXHIBITION_HEROES) {
      expect(toHeroFeature(hero)).toEqual({
        href: "/archive/exhibitions/e1",
        imageUrl: exhibition.coverImageUrl,
        imageAlt: "정기 사진전",
        eyebrow: "Exhibition",
        title: "정기 사진전",
        meta: `${formatKoreanDateRange(START, END)} · 학생회관`,
        layout: "poster",
        aspectRatio: null,
        testIds: {
          link: "home-hero-exhibition-card-e1",
          image: "home-hero-exhibition-image",
          meta: "home-hero-exhibition-meta",
        },
      });
    }
  });

  it("전시 포스터의 원본 크기를 알면 가로여도 덮지 않고 그 비율의 포스터 틀로 둔다", () => {
    const landscape = { width: 1684, height: 1190 };
    for (const hero of EXHIBITION_HEROES) {
      expect(toHeroFeature(hero, [landscape])).toMatchObject({
        layout: "poster",
        aspectRatio: 1684 / 1190,
      });
    }
    expect(
      toHeroFeature({ type: "exhibition", exhibitions: [exhibition] }, [
        { width: 800, height: 1200 },
      ]),
    ).toMatchObject({ layout: "poster", aspectRatio: 800 / 1200 });
  });

  it("전시가 아닌 히어로는 넘긴 포스터 크기를 쓰지 않는다", () => {
    expect(
      toHeroFeature({ type: "activity", activity }, [{ width: 1684, height: 1190 }]),
    ).toMatchObject({ layout: "cover", aspectRatio: null });
  });

  it("고른 전시가 여럿이면 순서대로 장마다 그리고, 포스터 크기를 장마다 맞춘다", () => {
    const features = toHeroFeatures(
      { type: "exhibition", exhibitions: [exhibition2, exhibition] },
      [{ width: 1000, height: 1000 }, null],
    );

    expect(features.map((feature) => [feature.href, feature.aspectRatio])).toEqual([
      ["/archive/exhibitions/e2", 1],
      ["/archive/exhibitions/e1", null],
    ]);
    expect(features[0]?.testIds.link).toBe("home-hero-exhibition-card-e2");
  });

  it("히어로가 보여 주는 전시만 크기를 읽을 대상으로 고른다", () => {
    expect(getHeroExhibitions({ type: "latest_exhibition", exhibition })).toEqual([
      exhibition,
    ]);
    expect(
      getHeroExhibitions({ type: "exhibition", exhibitions: [exhibition2, exhibition] }),
    ).toEqual([exhibition2, exhibition]);
    expect(getHeroExhibitions({ type: "latest_exhibition", exhibition: null })).toEqual(
      [],
    );
    expect(getHeroExhibitions({ type: "activity", activity })).toEqual([]);
    expect(
      getHeroExhibitions({
        type: "custom",
        items: [
          { type: "activity", activity },
          { type: "exhibition", exhibition: exhibition2 },
          { type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP },
          { type: "exhibition", exhibition },
        ],
      }),
    ).toEqual([exhibition2, exhibition]);
  });

  it("직접 고른 장은 섞인 순서대로 그리고, 포스터 크기는 전시 장의 차례로 짝짓는다", () => {
    const features = toHeroFeatures(
      {
        type: "custom",
        items: [
          { type: "exhibition", exhibition: exhibition2 },
          { type: "activity", activity },
          {
            type: "graduation_snap",
            graduationSnap: { ...DEFAULT_GRADUATION_SNAP, posterImage: POSTER },
          },
          { type: "exhibition", exhibition },
        ],
      },
      // getHeroExhibitions 순서(e2, e1)
      [
        { width: 1000, height: 1000 },
        { width: 800, height: 1200 },
      ],
    );

    expect(
      features.map((feature) => [feature.href, feature.layout, feature.aspectRatio]),
    ).toEqual([
      ["/archive/exhibitions/e2", "poster", 1],
      ["/archive/records/a1", "cover", null],
      ["/about/graduation-snap", "poster", 0.8],
      ["/archive/exhibitions/e1", "poster", 800 / 1200],
    ]);
    // 같은 전시·활동은 두 번 들어올 수 없으므로 장마다 링크 testid 가 다르다.
    expect(new Set(features.map((feature) => feature.testIds.link)).size).toBe(4);
  });

  it("전시가 하나도 없으면 그릴 것이 없다", () => {
    expect(toHeroFeature({ type: "latest_exhibition", exhibition: null })).toBeNull();
  });

  it("활동은 화면을 덮는 가로 사진으로, 활동 기록으로 간다", () => {
    expect(toHeroFeature({ type: "activity", activity })).toMatchObject({
      href: "/archive/records/a1",
      eyebrow: "Activity",
      meta: formatKoreanDateRange(START, END),
      layout: "cover",
      testIds: {
        link: "home-hero-activity-feature-a1",
        image: "home-hero-activity-image",
        meta: "home-hero-activity-meta",
      },
    });
  });

  it("졸업스냅은 세로 포스터를 원본 비율 그대로 보여 주고 신청 기간을 적는다", () => {
    expect(
      toHeroFeature({
        type: "graduation_snap",
        graduationSnap: { ...DEFAULT_GRADUATION_SNAP, posterImage: POSTER },
      }),
    ).toMatchObject({
      href: "/about/graduation-snap",
      imageUrl: POSTER.imageUrl,
      eyebrow: "Graduation Snap",
      title: DEFAULT_GRADUATION_SNAP.title,
      meta: "신청 기간 2026.12.15 - 2027.02.07",
      layout: "poster",
      aspectRatio: 0.8,
      testIds: { link: "home-hero-graduation-snap" },
    });
  });

  it("졸업스냅 포스터가 없으면 대표 사진을 쓰고, 가로로 넓은 사진이면 화면을 덮는다", () => {
    expect(
      toHeroFeature({
        type: "graduation_snap",
        graduationSnap: { ...DEFAULT_GRADUATION_SNAP, featureImage: WIDE_FEATURE },
      }),
    ).toMatchObject({ imageUrl: WIDE_FEATURE.imageUrl, layout: "cover" });
  });

  it("졸업스냅 사진이 없거나 크기를 모르면 포스터 자리로 둔다", () => {
    expect(
      toHeroFeature({ type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP }),
    ).toMatchObject({ imageUrl: null, layout: "poster", aspectRatio: null });
    expect(
      toHeroFeature({
        type: "graduation_snap",
        graduationSnap: {
          ...DEFAULT_GRADUATION_SNAP,
          posterImage: { ...POSTER, width: null, height: null },
        },
      }),
    ).toMatchObject({ layout: "poster", aspectRatio: null });
  });
});
