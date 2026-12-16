import { describe, expect, it } from "vitest";
import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { resolvePublicHomeHero } from "@/features/public/model/home-hero";

const exhibition = (id: string) => ({ id, title: `전시 ${id}` }) as ApiExhibition;
const activity = (id: string) => ({ id, title: `활동 ${id}` }) as ApiActivity;

const LATEST = exhibition("latest");

const resolve = (
  settings: Parameters<typeof resolvePublicHomeHero>[0]["settings"],
  targets: Partial<Parameters<typeof resolvePublicHomeHero>[0]> = {},
) =>
  resolvePublicHomeHero({
    settings,
    latestExhibition: LATEST,
    targetExhibition: null,
    targetActivity: null,
    graduationSnap: null,
    ...targets,
  });

describe("resolvePublicHomeHero", () => {
  it("기본 설정이면 가장 최근 전시를 그린다", () => {
    expect(
      resolve({ homeHeroType: "latest_exhibition", homeHeroTargetId: null }),
    ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
  });

  it("고른 전시·활동·졸업스냅을 그린다", () => {
    expect(
      resolve(
        { homeHeroType: "exhibition", homeHeroTargetId: "e1" },
        { targetExhibition: exhibition("e1") },
      ),
    ).toEqual({ type: "exhibition", exhibition: exhibition("e1") });
    expect(
      resolve(
        { homeHeroType: "activity", homeHeroTargetId: "a1" },
        { targetActivity: activity("a1") },
      ),
    ).toEqual({ type: "activity", activity: activity("a1") });
    expect(
      resolve(
        { homeHeroType: "graduation_snap", homeHeroTargetId: null },
        { graduationSnap: DEFAULT_GRADUATION_SNAP },
      ),
    ).toEqual({ type: "graduation_snap", graduationSnap: DEFAULT_GRADUATION_SNAP });
  });

  it("고른 전시·활동이 이제 없으면 가장 최근 전시로 대신한다", () => {
    expect(resolve({ homeHeroType: "exhibition", homeHeroTargetId: "gone" })).toEqual({
      type: "latest_exhibition",
      exhibition: LATEST,
    });
    expect(resolve({ homeHeroType: "activity", homeHeroTargetId: "gone" })).toEqual({
      type: "latest_exhibition",
      exhibition: LATEST,
    });
  });

  it("불러온 대상이 설정의 id와 다르면 쓰지 않는다", () => {
    expect(
      resolve(
        { homeHeroType: "exhibition", homeHeroTargetId: "e1" },
        { targetExhibition: exhibition("e2") },
      ),
    ).toEqual({ type: "latest_exhibition", exhibition: LATEST });
  });

  it("전시가 하나도 없으면 최근 전시 자리를 null로 둔다", () => {
    expect(
      resolvePublicHomeHero({
        settings: { homeHeroType: "activity", homeHeroTargetId: "gone" },
        latestExhibition: null,
        targetExhibition: null,
        targetActivity: null,
        graduationSnap: null,
      }),
    ).toEqual({ type: "latest_exhibition", exhibition: null });
  });
});
