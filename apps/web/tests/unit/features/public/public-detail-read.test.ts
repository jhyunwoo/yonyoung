import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as HonoClient from "@/server/http/hono-client";

const cacheLife = vi.fn<(profile: unknown) => void>();
const honoRequest = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({
  getApiBaseUrl: () => "https://api.example.com",
  getProxyClientIpSecret: () => undefined,
}));
vi.mock("next/cache", () => ({
  cacheLife: (profile: unknown) => cacheLife(profile),
  cacheTag: () => {},
}));
vi.mock("@/server/http/hono-client", async () => {
  const actual = await vi.importActual<typeof HonoClient>("@/server/http/hono-client");
  return {
    HonoApiError: actual.HonoApiError,
    honoRequest: (...args: unknown[]) => honoRequest(...args),
  };
});

const { HonoApiError } = await import("@/server/http/hono-client");
const {
  PLACEHOLDER_PARAM_ID,
  getPublicActivityById,
  getPublicExhibitionById,
  getUnavailableDetail,
} = await import("@/features/public/server/public-read-service");

const readers = [
  ["활동", getPublicActivityById],
  ["전시", getPublicExhibitionById],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe.each(readers)("공개 %s 상세 읽기", (_label, read) => {
  // /archive/records/abc 처럼 형식이 틀린 id는 API가 400으로 거절한다. 던지면 페이지가 잡아도
  // 렌더 오류로 보고됐다(YONYOUNG-WEB-C).
  it.each([400, 404])(
    "API가 %i로 답하면 던지지 않고 null을 저장하지 않는다",
    async (status) => {
      honoRequest.mockRejectedValueOnce(
        new HonoApiError({ status, code: "BAD_REQUEST", message: "rejected" }),
      );

      // 캐시 저장소는 만료된 항목을 지우지 않아, 지어낸 id마다 항목이 영구히 쌓인다.
      await expect(read("abc")).resolves.toBeNull();
      expect(cacheLife.mock.calls).toEqual([[{ stale: 0, revalidate: 0, expire: 0 }]]);
    },
  );

  // 게시물이 하나도 없을 때 빌드가 프리렌더하는 id다. 저장하지 않는 결과는 프리렌더를 실패시킨다.
  it("빌드용 자리표시자 id의 null은 짧게 캐시한다", async () => {
    honoRequest.mockRejectedValueOnce(
      new HonoApiError({ status: 400, code: "BAD_REQUEST", message: "rejected" }),
    );

    await expect(read(PLACEHOLDER_PARAM_ID)).resolves.toBeNull();
    expect(cacheLife.mock.calls).toEqual([["minutes"]]);
  });

  it("API 장애는 그대로 던져 캐시하지 않는다", async () => {
    const outage = new HonoApiError({ status: 503, message: "unavailable" });
    honoRequest.mockRejectedValueOnce(outage);

    await expect(read("abc")).rejects.toBe(outage);
  });

  it("id를 API 경로 한 칸으로만 넣는다", async () => {
    honoRequest.mockResolvedValueOnce({ id: "x" });

    await read("../admin?x=1");
    const { path } = honoRequest.mock.calls[0]![0] as { path: string };
    expect(path).toContain("..%2Fadmin%3Fx%3D1");
    expect(path).not.toContain("../admin");
  });

  // 저장하지 않는 null은 옛 항목을 바꾸지 못한다. 웹 캐시를 비우지 않고 지운 게시물(MCP·API)은
  // 만료돼야 사라지므로, 만료가 갱신 시점보다 한참 뒤면 그동안 계속 공개된다.
  it("찾으면 하루 동안 캐시하고 갱신 시점 한 시간 뒤에는 만료시킨다", async () => {
    honoRequest.mockResolvedValueOnce({ id: "found" });

    await expect(read("found")).resolves.toEqual({ id: "found" });
    expect(cacheLife.mock.calls).toEqual([
      [{ stale: 300, revalidate: 86_400, expire: 90_000 }],
    ]);
  });
});

// 페이지는 API 장애를 404로 그린다. 수명을 정하지 않으면 멀쩡한 게시물의 404가 장애가 끝난 뒤에도
// 페이지 캐시에 남는다.
describe("장애로 읽지 못한 상세", () => {
  it("null을 저장하지 않아 페이지도 저장되지 않게 한다", async () => {
    await expect(getUnavailableDetail("act-1")).resolves.toBeNull();
    expect(cacheLife.mock.calls).toEqual([[{ stale: 0, revalidate: 0, expire: 0 }]]);
  });

  it("빌드용 자리표시자는 짧게 캐시해 API 없이도 빌드된다", async () => {
    await expect(getUnavailableDetail(PLACEHOLDER_PARAM_ID)).resolves.toBeNull();
    expect(cacheLife.mock.calls).toEqual([["minutes"]]);
  });
});
