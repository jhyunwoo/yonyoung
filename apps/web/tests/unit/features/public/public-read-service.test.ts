import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("public-read-service", () => {
  beforeEach(() => {
    process.env.API_BASE_URL = "https://api.example.com";
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parses successful public activities response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: "act-1",
                title: "테스트 활동",
                description: "설명",
                startDate: 1700000000000,
                endDate: 1700003600000,
                coverImageUrl: "https://cdn.example.com/a.jpg",
                generationId: "gen-1",
                createdAt: 1700000000000,
                updatedAt: 1700003600000,
                updatedBy: null,
                detailImages: [],
              },
            ],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      ),
    );

    const { listPublicActivities } =
      await import("@/features/public/server/public-read-service");
    const result = await listPublicActivities();

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("act-1");
    // 관리자 쓰기 직후 재조회가 API 공개 캐시의 옛 응답을 받지 않도록 fresh 표식을 붙인다.
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(
      "https://api.example.com/api/public/activities?fresh=1",
    );
  });

  it("returns fallback empty list when schema validation fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: [{ invalid: true }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const { listPublicActivities } =
      await import("@/features/public/server/public-read-service");
    const result = await listPublicActivities();

    expect(result).toEqual([]);
  });

  it("returns fallback empty list when request aborts/times out", async () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));

    const { listPublicActivities } =
      await import("@/features/public/server/public-read-service");
    const result = await listPublicActivities();

    expect(result).toEqual([]);
  });

  it("falls back to the default graduation snap content when the read fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));

    const { getPublicGraduationSnap } =
      await import("@/features/public/server/public-read-service");
    const { DEFAULT_GRADUATION_SNAP } =
      await import("@yonyoung/contracts/graduation-snap");

    await expect(getPublicGraduationSnap()).resolves.toEqual(DEFAULT_GRADUATION_SNAP);
  });

  it("falls back to the latest exhibition when the chosen hero activity is gone", async () => {
    const { DEFAULT_SITE_SETTINGS } = await import("@yonyoung/contracts");
    const exhibition = {
      id: "exh-1",
      title: "정기 전시",
      startDate: 1700000000000,
      endDate: 1700003600000,
      generationId: "gen-1",
      place: "연희관",
      coverImageUrl: "https://cdn.example.com/e.jpg",
      description: "설명",
      createdAt: 1700000000000,
      updatedAt: 1700003600000,
      updatedBy: null,
      detailImages: [],
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/public/site-settings")) {
          return json({
            data: {
              ...DEFAULT_SITE_SETTINGS,
              homeHeroType: "activity",
              homeHeroTargetId: "deleted-activity",
            },
          });
        }
        if (url.includes("/api/public/exhibitions")) {
          return json({ data: [exhibition] });
        }
        return json(
          { error: { code: "NOT_FOUND", message: "없음" }, requestId: "req-1" },
          404,
        );
      }),
    );

    const { getPublicHomeHero } =
      await import("@/features/public/server/public-read-service");
    const hero = await getPublicHomeHero();

    expect(hero.type).toBe("latest_exhibition");
    expect(hero.type === "latest_exhibition" && hero.exhibition?.id).toBe("exh-1");
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toContain(
      "https://api.example.com/api/public/activities/deleted-activity?fresh=1",
    );
  });

  it("reads every chosen hero exhibition in order and skips the ones that are gone", async () => {
    const { DEFAULT_SITE_SETTINGS } = await import("@yonyoung/contracts");
    const exhibition = (id: string) => ({
      id,
      title: `전시 ${id}`,
      startDate: 1700000000000,
      endDate: 1700003600000,
      generationId: "gen-1",
      place: "연희관",
      coverImageUrl: `https://cdn.example.com/${id}.jpg`,
      description: "설명",
      createdAt: 1700000000000,
      updatedAt: 1700003600000,
      updatedBy: null,
      detailImages: [],
    });
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/public/site-settings")) {
          return json({
            data: {
              ...DEFAULT_SITE_SETTINGS,
              homeHeroType: "exhibition",
              homeHeroTargetId: null,
              homeHeroExhibitionIds: ["exh-2", "deleted", "exh-1"],
            },
          });
        }
        for (const id of ["exh-1", "exh-2"]) {
          if (url.includes(`/api/public/exhibitions/${id}`)) {
            return json({ data: exhibition(id) });
          }
        }
        if (
          url.includes("/api/public/exhibitions?") ||
          url.endsWith("/api/public/exhibitions")
        ) {
          return json({ data: [exhibition("exh-1")] });
        }
        return json(
          { error: { code: "NOT_FOUND", message: "없음" }, requestId: "req-1" },
          404,
        );
      }),
    );

    const { getPublicHomeHero } =
      await import("@/features/public/server/public-read-service");
    const hero = await getPublicHomeHero();

    expect(hero.type).toBe("exhibition");
    expect(
      hero.type === "exhibition" && hero.exhibitions.map((exhibition) => exhibition.id),
    ).toEqual(["exh-2", "exh-1"]);
  });

  it("reads the mixed custom hero items in order and skips the ones that are gone", async () => {
    const { DEFAULT_SITE_SETTINGS } = await import("@yonyoung/contracts");
    const { DEFAULT_GRADUATION_SNAP } =
      await import("@yonyoung/contracts/graduation-snap");
    const exhibition = {
      id: "exh-1",
      title: "정기 전시",
      startDate: 1700000000000,
      endDate: 1700003600000,
      generationId: "gen-1",
      place: "연희관",
      coverImageUrl: "https://cdn.example.com/exh-1.jpg",
      description: "설명",
      createdAt: 1700000000000,
      updatedAt: 1700003600000,
      updatedBy: null,
      detailImages: [],
    };
    const activity = {
      id: "act-1",
      title: "봄 출사",
      generationId: "gen-1",
      startDate: 1700000000000,
      endDate: 1700003600000,
      coverImageUrl: "https://cdn.example.com/act-1.jpg",
      description: "설명",
      createdAt: 1700000000000,
      updatedAt: 1700003600000,
      updatedBy: null,
      detailImages: [],
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/public/site-settings")) {
          return json({
            data: {
              ...DEFAULT_SITE_SETTINGS,
              homeHeroType: "custom",
              homeHeroTargetId: null,
              homeHeroItems: [
                { type: "activity", id: "act-1" },
                { type: "exhibition", id: "deleted" },
                { type: "graduation_snap" },
                { type: "exhibition", id: "exh-1" },
              ],
            },
          });
        }
        if (url.includes("/api/public/activities/act-1")) {
          return json({ data: activity });
        }
        if (url.includes("/api/public/graduation-snap")) {
          return json({ data: DEFAULT_GRADUATION_SNAP });
        }
        if (url.includes("/api/public/exhibitions/exh-1")) {
          return json({ data: exhibition });
        }
        if (
          url.includes("/api/public/exhibitions?") ||
          url.endsWith("/api/public/exhibitions")
        ) {
          return json({ data: [exhibition] });
        }
        return json(
          { error: { code: "NOT_FOUND", message: "없음" }, requestId: "req-1" },
          404,
        );
      }),
    );

    const { getPublicHomeHero } =
      await import("@/features/public/server/public-read-service");
    const hero = await getPublicHomeHero();

    expect(hero.type).toBe("custom");
    expect(hero.type === "custom" && hero.items.map((item) => item.type)).toEqual([
      "activity",
      "graduation_snap",
      "exhibition",
    ]);
  });

  describe("cacheLife", () => {
    const cacheLife = vi.fn();

    beforeEach(() => {
      cacheLife.mockReset();
      vi.doMock("next/cache", () => ({ cacheLife, cacheTag: vi.fn() }));
    });

    afterEach(() => {
      vi.doUnmock("next/cache");
    });

    const jsonResponse = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    it("caches a successful read with its normal profile", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

      const { listPublicActivities } =
        await import("@/features/public/server/public-read-service");
      await listPublicActivities();

      expect(cacheLife.mock.calls).toEqual([["days"]]);
    });

    // 지워진 글의 수명 0이 홈까지 번지면 홈 전체가 캐시에서 빠진다.
    it("keeps its own lifetime for hero targets, even when one is gone", async () => {
      const { DEFAULT_SITE_SETTINGS } = await import("@yonyoung/contracts");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          if (input.includes("/site-settings")) {
            return jsonResponse({
              data: {
                ...DEFAULT_SITE_SETTINGS,
                homeHeroType: "activity",
                homeHeroTargetId: "5b1f0c1e-8f3f-4c39-9d7c-1f1f0a0b0c0d",
              },
            });
          }
          return input.includes("/activities/")
            ? new Response(
                JSON.stringify({ error: { code: "NOT_FOUND", message: "없음" } }),
                { status: 404, headers: { "content-type": "application/json" } },
              )
            : jsonResponse({ data: [] });
        }),
      );

      const { getPublicHomeHero } =
        await import("@/features/public/server/public-read-service");
      await getPublicHomeHero();

      const calls = cacheLife.mock.calls.map(([profile]) => profile as unknown);
      const missing = calls.findIndex((profile) => typeof profile === "object");
      expect(missing).toBeGreaterThanOrEqual(0);
      expect(calls.slice(missing + 1)).toContain("minutes");
    });

    // 회원 탈퇴 처리(MCP·API)는 웹 캐시를 비우지 못한다. 지운 회원이 하루 넘게 공개되지 않게 한다.
    it("refreshes the public member list within hours", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

      const { listPublicPhotographers } =
        await import("@/features/public/server/public-read-service");
      await listPublicPhotographers();

      expect(cacheLife.mock.calls).toEqual([["hours"]]);
    });

    // 폴백을 days/hours 로 굳히면 API 장애가 끝난 뒤에도 그 수명 동안 빈 화면이 남는다.
    it("caches a fallback only for minutes", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));

      const { getPublicSiteSettings } =
        await import("@/features/public/server/public-read-service");
      await getPublicSiteSettings();

      expect(cacheLife.mock.calls).toEqual([["minutes"]]);
    });

    it("keeps the featured exhibition short-lived when the list read failed", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));

      const { getFeaturedPublicExhibition } =
        await import("@/features/public/server/public-read-service");
      const result = await getFeaturedPublicExhibition();

      expect(result).toBeNull();
      expect(cacheLife.mock.calls).toEqual([["minutes"], ["minutes"]]);
    });

    it("caches the featured exhibition for hours when the list read succeeded", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

      const { getFeaturedPublicExhibition } =
        await import("@/features/public/server/public-read-service");
      await getFeaturedPublicExhibition();

      expect(cacheLife.mock.calls).toEqual([["days"], ["hours"]]);
    });
  });
});
