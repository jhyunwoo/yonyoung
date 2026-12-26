import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PUBLIC_CACHE_CONTROL,
  respondWithPublicCache,
  withPublicCacheHeaders,
} from "../shared/http/public-cache";
import type { HonoAppEnv } from "../shared/env/bindings";
import { Hono, type Context } from "hono";

type WaitUntilCollector = {
  waitUntil: (promise: Promise<unknown>) => void;
  flush: () => Promise<void>;
  calledTimes: () => number;
};

const createWaitUntilCollector = (): WaitUntilCollector => {
  const pending: Promise<unknown>[] = [];
  const waitUntilSpy = vi.fn((promise: Promise<unknown>) => {
    pending.push(promise.catch(() => undefined));
  });

  return {
    waitUntil: waitUntilSpy,
    flush: async () => {
      await Promise.all(pending);
    },
    calledTimes: () => waitUntilSpy.mock.calls.length,
  };
};

const createContext = (
  input?: {
    url?: string;
    headers?: HeadersInit;
    waitUntil?: (promise: Promise<unknown>) => void;
    kv?: KVNamespace;
    proxySecret?: string;
  },
) => {
  const url = input?.url ?? "https://example.com/api/public/activities";
  const variables = new Map<string, unknown>();
  return {
    req: {
      url,
      raw: new Request(url, {
        headers: input?.headers,
      }),
      header: (name: string) => new Headers(input?.headers).get(name) ?? undefined,
    },
    executionCtx: input?.waitUntil
      ? {
          waitUntil: input.waitUntil,
        }
      : undefined,
    env: {
      ...(input?.kv ? { PUBLIC_API_CACHE: input.kv } : {}),
      ...(input?.proxySecret
        ? { PROXY_CLIENT_IP_SECRET: input.proxySecret }
        : {}),
    },
    set: (key: string, value: unknown) => {
      variables.set(key, value);
    },
    get: (key: string) => variables.get(key),
  } as unknown as Context<HonoAppEnv>;
};

const createCacheMock = () => ({
  match: vi.fn<() => Promise<Response | undefined>>(async () => undefined),
  put: vi.fn<(request: Request, response: Response) => Promise<void>>(
    async () => undefined,
  ),
  delete: vi.fn<(request: Request) => Promise<boolean>>(async () => true),
});

const createKvMock = () => {
  const store = new Map<string, string>();
  const get = vi.fn(async (key: string, options?: { type?: string }) => {
    const value = store.get(key);
    if (value === undefined) {
      return null;
    }
    return options?.type === "json" ? JSON.parse(value) : value;
  });
  const put = vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  });

  return {
    binding: {
      get,
      put,
    } as unknown as KVNamespace,
    get,
    put,
    store,
  };
};

describe("public cache helpers", () => {
  const originalCaches = (globalThis as { caches?: unknown }).caches;

  afterEach(() => {
    (globalThis as { caches?: unknown }).caches = originalCaches;
    vi.restoreAllMocks();
  });

  it("cache.put 실패 시에도 정상 응답을 반환한다", async () => {
    const waitUntil = createWaitUntilCollector();
    (globalThis as { caches?: unknown }).caches = {
      default: {
        match: vi.fn(async () => undefined),
        put: vi.fn(async () => {
          throw new Error("cache write failed");
        }),
      },
    };

    const response = await respondWithPublicCache(
      createContext({ waitUntil: waitUntil.waitUntil }),
      async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(waitUntil.calledTimes()).toBe(1);

    await waitUntil.flush();
  });

  it("실패 응답은 cache-control 헤더를 주입하지 않는다", async () => {
    const response = withPublicCacheHeaders(
      new Response("boom", {
        status: 500,
      }),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("캐시 hit 시 데이터 빌더를 다시 호출하지 않는다", async () => {
    const cached = new Response(JSON.stringify({ data: [{ id: "cached" }] }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": PUBLIC_CACHE_CONTROL,
        "x-public-cache-cached-at": `${Date.now()}`,
      },
    });

    const buildResponse = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: "fresh" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    (globalThis as { caches?: unknown }).caches = {
      default: {
        match: vi.fn(async () => cached.clone()),
        put: vi.fn(async () => undefined),
      },
    };

    const response = await respondWithPublicCache(createContext(), buildResponse);

    expect(response.status).toBe(200);
    expect(buildResponse).not.toHaveBeenCalled();
    expect(response.headers.get("x-public-cache-status")).toBe("hit");
    expect(response.headers.get("x-public-cache-source")).toBe("edge");

    const body = (await response.json()) as { data: Array<{ id: string }> };
    expect(body.data[0]?.id).toBe("cached");
  });

  it("stale 캐시는 즉시 반환하고 waitUntil로 백그라운드 재검증한다", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);

    const cacheMock = createCacheMock();
    const waitUntil = createWaitUntilCollector();

    const staleCached = new Response(JSON.stringify({ data: [{ id: "stale" }] }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": PUBLIC_CACHE_CONTROL,
        "x-public-cache-cached-at": `${now - 130_000}`,
      },
    });

    cacheMock.match.mockResolvedValueOnce(staleCached.clone());
    (globalThis as { caches?: unknown }).caches = {
      default: cacheMock,
    };

    const buildResponse = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: "fresh" }] }), {
        status: 200,
        headers: {
          "content-type": "application/json",
        },
      }),
    );

    const response = await respondWithPublicCache(
      createContext({ waitUntil: waitUntil.waitUntil }),
      buildResponse,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-public-cache-status")).toBe("stale");
    expect(response.headers.get("x-public-cache-source")).toBe("edge");
    expect(await response.json()).toEqual({ data: [{ id: "stale" }] });
    expect(waitUntil.calledTimes()).toBe(1);

    await waitUntil.flush();

    expect(buildResponse).toHaveBeenCalledTimes(1);
    expect(cacheMock.put).toHaveBeenCalledTimes(1);
  });

  it("Authorization/Cookie 요청은 개인화 가능성이 있어 캐시를 우회한다", async () => {
    const cacheMock = createCacheMock();
    (globalThis as { caches?: unknown }).caches = {
      default: cacheMock,
    };

    const response = await respondWithPublicCache(
      createContext({
        headers: {
          cookie: "better-auth.session_token=session-token",
        },
      }),
      async () =>
        new Response(JSON.stringify({ data: [{ id: "fresh" }] }), {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        }),
    );

    expect(response.status).toBe(200);
    expect(cacheMock.match).not.toHaveBeenCalled();
    expect(cacheMock.put).not.toHaveBeenCalled();
    expect(response.headers.get("x-public-cache-status")).toBe("bypass");
    expect(response.headers.get("x-public-cache-source")).toBe("bypass");
  });

  it("Set-Cookie를 포함한 응답은 캐시하지 않는다", async () => {
    const cacheMock = createCacheMock();
    const waitUntil = createWaitUntilCollector();
    (globalThis as { caches?: unknown }).caches = {
      default: cacheMock,
    };

    const response = await respondWithPublicCache(
      createContext({ waitUntil: waitUntil.waitUntil }),
      async () =>
        new Response(JSON.stringify({ data: [{ id: "fresh" }] }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie": "sample-token=abc; Path=/; HttpOnly",
          },
        }),
    );

    expect(response.status).toBe(200);
    expect(waitUntil.calledTimes()).toBe(0);
    expect(cacheMock.put).not.toHaveBeenCalled();
    expect(response.headers.get("x-public-cache-status")).toBe("skip-store");
  });

  it("edge cache가 없는 리전에서도 KV hit로 D1 조회를 건너뛴다", async () => {
    const kv = createKvMock();
    const firstWaitUntil = createWaitUntilCollector();
    (globalThis as { caches?: unknown }).caches = undefined;

    const firstResponse = await respondWithPublicCache(
      createContext({
        kv: kv.binding,
        waitUntil: firstWaitUntil.waitUntil,
      }),
      async () =>
        new Response(JSON.stringify({ data: [{ id: "from-origin" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    expect(firstResponse.headers.get("x-public-cache-status")).toBe("miss");
    expect(firstResponse.headers.get("x-public-cache-source")).toBe("origin");
    expect(firstWaitUntil.calledTimes()).toBe(1);
    await firstWaitUntil.flush();
    expect(kv.put).toHaveBeenCalledTimes(1);

    const buildResponse = vi.fn(async () => new Response("unexpected"));
    const secondResponse = await respondWithPublicCache(
      createContext({ kv: kv.binding }),
      buildResponse,
    );

    expect(buildResponse).not.toHaveBeenCalled();
    expect(secondResponse.headers.get("x-public-cache-status")).toBe("hit");
    expect(secondResponse.headers.get("x-public-cache-source")).toBe("kv");
    expect(await secondResponse.json()).toEqual({
      data: [{ id: "from-origin" }],
    });
  });

  it("KV hit를 현재 리전의 edge cache에 백필한다", async () => {
    const kv = createKvMock();
    const seedWaitUntil = createWaitUntilCollector();
    (globalThis as { caches?: unknown }).caches = undefined;

    await respondWithPublicCache(
      createContext({
        kv: kv.binding,
        waitUntil: seedWaitUntil.waitUntil,
      }),
      async () =>
        new Response(JSON.stringify({ data: [{ id: "kv-cached" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    await seedWaitUntil.flush();

    const edgeCache = createCacheMock();
    const backfillWaitUntil = createWaitUntilCollector();
    (globalThis as { caches?: unknown }).caches = {
      default: edgeCache,
    };
    const buildResponse = vi.fn(async () => new Response("unexpected"));

    const response = await respondWithPublicCache(
      createContext({
        kv: kv.binding,
        waitUntil: backfillWaitUntil.waitUntil,
      }),
      buildResponse,
    );

    expect(buildResponse).not.toHaveBeenCalled();
    expect(response.headers.get("x-public-cache-source")).toBe("kv");
    expect(backfillWaitUntil.calledTimes()).toBe(1);
    await backfillWaitUntil.flush();
    expect(edgeCache.put).toHaveBeenCalledTimes(1);
  });

  it("KV 장애나 손상 데이터는 원본 응답으로 안전하게 폴백한다", async () => {
    const kv = createKvMock();
    kv.get.mockResolvedValueOnce({ version: 999 });
    const buildResponse = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: "fresh" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    (globalThis as { caches?: unknown }).caches = undefined;

    const response = await respondWithPublicCache(
      createContext({ kv: kv.binding }),
      buildResponse,
    );

    expect(buildResponse).toHaveBeenCalledTimes(1);
    expect(response.headers.get("x-public-cache-source")).toBe("origin");
    expect(await response.json()).toEqual({ data: [{ id: "fresh" }] });
  });

  it("개인화 가능 요청은 KV도 조회하거나 기록하지 않는다", async () => {
    const kv = createKvMock();
    (globalThis as { caches?: unknown }).caches = undefined;

    const response = await respondWithPublicCache(
      createContext({
        headers: { authorization: "Bearer example-token" },
        kv: kv.binding,
      }),
      async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    expect(response.headers.get("x-public-cache-status")).toBe("bypass");
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("fresh=1 요청은 어떤 캐시도 읽거나 쓰지 않고 no-store로 응답한다", async () => {
    const edgeCache = createCacheMock();
    edgeCache.match.mockResolvedValue(
      withPublicCacheHeaders(new Response("stale", { status: 200 })),
    );
    vi.stubGlobal("caches", { default: edgeCache });
    const kv = createKvMock();
    const collector = createWaitUntilCollector();
    const c = createContext({
      url: "https://example.com/api/public/activities?fresh=1",
      waitUntil: collector.waitUntil,
      kv: kv.binding,
    });

    const response = await respondWithPublicCache(c, async () =>
      Response.json({ data: "latest" }),
    );
    await collector.flush();

    await expect(response.json()).resolves.toEqual({ data: "latest" });
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("x-public-cache-status")).toBe("bypass");
    expect(edgeCache.match).not.toHaveBeenCalled();
    expect(edgeCache.put).not.toHaveBeenCalled();
    expect(kv.binding.get).not.toHaveBeenCalled();
    expect(kv.binding.put).not.toHaveBeenCalled();
  });
  it("캐시 키는 공개 라우트가 실제로 쓰는 쿼리만 반영한다", async () => {
    vi.stubGlobal("caches", { default: createCacheMock() });
    const kv = createKvMock();
    const build = vi.fn(async () => Response.json({ data: [] }));
    const read = async (url: string) => {
      const collector = createWaitUntilCollector();
      const response = await respondWithPublicCache(
        createContext({ url, waitUntil: collector.waitUntil, kv: kv.binding }),
        build,
        { keyQueryParams: ["scope", "resourceId"] },
      );
      await collector.flush();
      return response.headers.get("x-public-cache-status");
    };
    const base = "https://example.com/api/public/attachments";

    // 임의의 쿼리로 매번 새 캐시 항목(=D1 조회 + KV 쓰기)을 만들 수 없어야 한다.
    expect(await read(`${base}?scope=site_donate&x=1`)).toBe("miss");
    expect(await read(`${base}?x=2&scope=site_donate`)).toBe("hit");
    expect(await read(`${base}?scope=site_donate&y=${"a".repeat(600)}`)).toBe("hit");
    expect(build).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledTimes(1);

    // 라우트가 쓰는 쿼리가 다르면 다른 항목이다.
    expect(await read(`${base}?scope=activity&resourceId=r-1`)).toBe("miss");
    expect(await read(`${base}?scope=activity&resourceId=r-2`)).toBe("miss");
    expect(build).toHaveBeenCalledTimes(3);
  });
  it("쿼리를 선언하지 않은 라우트는 scope·resourceId를 바꿔도 같은 캐시를 쓴다", async () => {
    vi.stubGlobal("caches", { default: createCacheMock() });
    const kv = createKvMock();
    const build = vi.fn(async () => Response.json({ data: [] }));

    for (const query of ["", "?scope=a", "?scope=b&resourceId=c"]) {
      const collector = createWaitUntilCollector();
      await respondWithPublicCache(
        createContext({
          url: `https://example.com/api/public/photographers${query}`,
          waitUntil: collector.waitUntil,
          kv: kv.binding,
        }),
        build,
      );
      await collector.flush();
    }

    expect(build).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });

  it("shouldStore가 거절한 응답은 저장하지 않는다", async () => {
    const edgeCache = createCacheMock();
    vi.stubGlobal("caches", { default: edgeCache });
    const kv = createKvMock();
    const collector = createWaitUntilCollector();

    const response = await respondWithPublicCache(
      createContext({ waitUntil: collector.waitUntil, kv: kv.binding }),
      async () => Response.json({ data: [] }),
      { shouldStore: () => false },
    );
    await collector.flush();

    expect(response.status).toBe(200);
    expect(edgeCache.put).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each(["edge", "kv"])(
    "낡은 캐시(%s)를 뒤에서 갱신할 때도 shouldStore가 거절한 응답은 저장하지 않는다",
    async (tier) => {
      const edgeCache = createCacheMock();
      vi.stubGlobal("caches", { default: edgeCache });
      const kv = createKvMock();
      const read = async (shouldStore: () => boolean) => {
        const collector = createWaitUntilCollector();
        const response = await respondWithPublicCache(
          createContext({ waitUntil: collector.waitUntil, kv: kv.binding }),
          async () => Response.json({ data: [] }),
          { shouldStore },
        );
        await collector.flush();
        return response.headers.get("x-public-cache-status");
      };
      vi.useFakeTimers();
      try {
        expect(await read(() => true)).toBe("miss");
        vi.setSystemTime(Date.now() + 200_000);
        if (tier === "kv") {
          edgeCache.match.mockResolvedValue(undefined);
        }
        edgeCache.put.mockClear();
        kv.put.mockClear();

        expect(await read(() => false)).toBe("stale");
        expect(edgeCache.put).not.toHaveBeenCalled();
        expect(kv.put).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  // 뒤에서 도는 재조회의 c.json은 먼저 나간 응답(c.res)의 헤더를 물려받는다. 그 no-store를 저장 거절로
  // 읽으면 캐시가 갱신되지 않아 fresh=1 요청마다 D1을 읽는다.
  it("비밀 없이 온 fresh=1 요청이 낡은 캐시의 갱신을 막지 못한다", async () => {
    vi.stubGlobal("caches", undefined);
    const kv = createKvMock();
    const read = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return [];
    });
    const app = new Hono<HonoAppEnv>();
    // 미들웨어가 있어야 Hono가 먼저 나간 응답을 c.res에 둔다(실제 앱과 같은 조건).
    app.use(async (_c, next) => next());
    app.get("/api/public/generations", (c) =>
      respondWithPublicCache(c, async () => c.json({ data: await read() })),
    );
    const request = async () => {
      const collector = createWaitUntilCollector();
      await app.request(
        "/api/public/generations?fresh=1",
        undefined,
        { PUBLIC_API_CACHE: kv.binding, PROXY_CLIENT_IP_SECRET: "s".repeat(32) },
        { waitUntil: collector.waitUntil, passThroughOnException() {} } as never,
      );
      await collector.flush();
    };

    const startedAt = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(startedAt);
    await request();
    now.mockReturnValue(startedAt + 150_000);
    await request();
    await request();
    await request();

    // 첫 저장 1번 + 낡은 뒤 갱신 1번
    expect(read).toHaveBeenCalledTimes(2);
    expect(kv.put).toHaveBeenCalledTimes(2);
  });

  // fresh=1은 웹 서버의 재조회용이다. 누구나 쓸 수 있으면 요청마다 D1을 읽게 만들 수 있으므로,
  // 공유 비밀이 설정된 구성에서는 비밀을 보낸 요청만 캐시를 건너뛴다.
  describe("공유 비밀이 설정된 구성의 fresh=1", () => {
    const SECRET = "shared-secret-for-client-ip";
    const read = async (
      kv: ReturnType<typeof createKvMock>,
      build: () => Promise<Response>,
      headers?: HeadersInit,
    ) => {
      const collector = createWaitUntilCollector();
      const response = await respondWithPublicCache(
        createContext({
          url: "https://example.com/api/public/activities?fresh=1",
          waitUntil: collector.waitUntil,
          kv: kv.binding,
          proxySecret: SECRET,
          headers,
        }),
        build,
      );
      await collector.flush();
      return response;
    };

    it("비밀 없이 온 요청은 캐시를 거치고, 응답은 바깥 캐시에 남지 않게 한다", async () => {
      vi.stubGlobal("caches", { default: createCacheMock() });
      const kv = createKvMock();
      const build = vi.fn(async () => Response.json({ data: "v1" }));

      const first = await read(kv, build);
      const second = await read(kv, build, {
        "x-yonyoung-proxy-auth": "wrong-secret-value-xxxxxxxxxxx",
      });

      expect(first.headers.get("x-public-cache-status")).toBe("miss");
      expect(second.headers.get("x-public-cache-status")).toBe("hit");
      expect(build).toHaveBeenCalledTimes(1);
      // 엔트리포인트 캐시는 URL로만 구분하므로, 여기에 남으면 웹 서버의 재조회가 낡은 값을 받는다.
      for (const response of [first, second]) {
        expect(response.headers.get("cache-control")).toBe(
          "private, no-store, max-age=0",
        );
      }
    });

    it("비밀을 보낸 요청은 어떤 캐시도 읽거나 쓰지 않는다", async () => {
      const edgeCache = createCacheMock();
      vi.stubGlobal("caches", { default: edgeCache });
      const kv = createKvMock();
      const build = vi.fn(async () => Response.json({ data: "latest" }));

      const response = await read(kv, build, { "x-yonyoung-proxy-auth": SECRET });

      expect(response.headers.get("x-public-cache-status")).toBe("bypass");
      expect(response.headers.get("cache-control")).toBe(
        "private, no-store, max-age=0",
      );
      expect(edgeCache.match).not.toHaveBeenCalled();
      expect(kv.get).not.toHaveBeenCalled();
      expect(kv.put).not.toHaveBeenCalled();
    });
  });

  describe("캐시에 없는 공개 읽기의 방문자별 한도", () => {
    const SECRET = "shared-secret-for-client-ip-0001";
    const read = (
      input: { limited: boolean; secret?: string; url?: string; headers?: HeadersInit },
      kv = createKvMock(),
    ) => {
      vi.stubGlobal("caches", undefined);
      const limit = vi.fn(async () => ({ success: !input.limited }));
      const build = vi.fn(async () => Response.json({ data: "v1" }));
      const context = createContext({
        url: input.url,
        kv: kv.binding,
        proxySecret: input.secret,
        headers: { "cf-connecting-ip": "203.0.113.7", ...input.headers },
      });
      (context.env as Record<string, unknown>).PUBLIC_READ_RATE_LIMITER = { limit };
      return { kv, limit, build, run: () => respondWithPublicCache(context, build) };
    };

    it("한도를 넘으면 원본을 읽지 않고 429로 거절한다", async () => {
      const { limit, build, run } = read({ limited: true, secret: SECRET });

      await expect(run()).rejects.toMatchObject({ httpStatus: 429 });
      expect(limit).toHaveBeenCalledWith({ key: "public-read:203.0.113.7" });
      expect(build).not.toHaveBeenCalled();
    });

    it("캐시에 있는 응답은 한도를 쓰지 않는다", async () => {
      const first = read({ limited: false, secret: SECRET });
      await first.run();
      const second = read({ limited: true, secret: SECRET }, first.kv);

      expect((await second.run()).status).toBe(200);
      expect(second.limit).not.toHaveBeenCalled();
    });

    it("웹 서버의 fresh 읽기와 비밀이 없는 구성에는 걸지 않는다", async () => {
      const fresh = read({
        limited: true,
        secret: SECRET,
        url: "https://example.com/api/public/activities?fresh=1",
        headers: { "x-yonyoung-proxy-auth": SECRET },
      });
      expect((await fresh.run()).status).toBe(200);
      expect(fresh.limit).not.toHaveBeenCalled();

      // 비밀이 없으면 웹을 거친 방문자가 모두 한 IP로 보여 서로의 한도를 쓴다.
      const noSecret = read({ limited: true });
      expect((await noSecret.run()).status).toBe(200);
      expect(noSecret.limit).not.toHaveBeenCalled();
    });
  });
});
