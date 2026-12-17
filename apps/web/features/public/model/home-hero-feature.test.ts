import { describe, expect, it } from "vitest";
import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { toHeroFeature } from "@/features/public/model/home-hero-feature";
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

describe("toHeroFeature", () => {
  it("전시(최근·고른 전시 모두)는 포스터 전체를 글 옆에 두고 기존 testid 를 쓴다", () => {
    for (const hero of [
      { type: "latest_exhibition", exhibition } as const,
      { type: "exhibition", exhibition } as const,
    ]) {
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
