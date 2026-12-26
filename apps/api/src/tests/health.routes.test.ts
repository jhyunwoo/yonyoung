import type * as HealthCheckModule from "../app/system/health-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HealthReport } from "../app/system/health-check";

const runInfrastructureHealthChecksMock = vi.hoisted(() =>
  vi.fn(async (): Promise<HealthReport> => ({
    status: "healthy" as const,
    checkedAt: "2030-01-01T00:00:00.000Z",
    durationMs: 1,
    summary: {
      total: 1,
      healthy: 1,
      unhealthy: 0,
      skipped: 0,
    },
    checks: [
      {
        service: "d1" as const,
        binding: "db",
        status: "healthy" as const,
        detail: "SELECT 1 succeeded",
        latencyMs: 1,
      },
    ],
  })),
);

vi.mock("../app/system/health-check", async (importOriginal) => {
  const actual = await importOriginal<typeof HealthCheckModule>();
  return {
    ...actual,
    runInfrastructureHealthChecks: runInfrastructureHealthChecksMock,
  };
});

import {
  IDs,
  createActor,
  createTestApp,
  expectErrorCode,
  readJson,
} from "./test-helpers";

/** 점검 함수에 전달된 depth 옵션을 읽는다(테스트 환경에서 첫 인자 env는 undefined다). */
const readCheckDepth = (): unknown =>
  (runInfrastructureHealthChecksMock.mock.calls[0] as unknown[] | undefined)?.[1];

describe("health routes", () => {
  beforeEach(() => {
    runInfrastructureHealthChecksMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("공개 liveness는 실제 shallow 점검을 실행하고 전체 상태만 준다", async () => {
    const app = createTestApp({ actor: null });

    const response = await app.request("/health");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-cache, must-revalidate",
    );
    // 어떤 인프라를 쓰고 무엇이 얼마나 걸렸는지는 공개하지 않는다.
    expect(await readJson(response)).toEqual({
      status: "healthy",
      checkedAt: expect.any(String),
    });
    expect(readCheckDepth()).toEqual({ depth: "shallow" });
  });

  it("공개 liveness는 점검 실패 시 503과 전체 상태만 반환한다", async () => {
    runInfrastructureHealthChecksMock.mockResolvedValueOnce({
      status: "unhealthy" as const,
      checkedAt: "2030-01-01T00:00:00.000Z",
      durationMs: 4,
      summary: { total: 1, healthy: 0, unhealthy: 1, skipped: 0 },
      checks: [
        {
          service: "r2" as const,
          binding: "r2",
          status: "unhealthy" as const,
          detail: "R2 list 읽기 프로브",
          error: "R2 unavailable",
          latencyMs: 4,
        },
      ],
    });
    const app = createTestApp({ actor: null });

    const response = await app.request("/health");

    expect(response.status).toBe(503);
    expect(await readJson(response)).toEqual({
      status: "unhealthy",
      checkedAt: "2030-01-01T00:00:00.000Z",
    });
  });

  it("인증되지 않은 요청은 401이며 인프라 점검을 실행하지 않는다", async () => {
    const app = createTestApp({ actor: null });

    const response = await app.request("/api/health/readiness");

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
    expect(runInfrastructureHealthChecksMock).not.toHaveBeenCalled();
  });

  it("일반 회원 요청은 403이며 인프라 점검을 실행하지 않는다", async () => {
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
    });

    const response = await app.request("/api/health/readiness");

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(runInfrastructureHealthChecksMock).not.toHaveBeenCalled();
  });

  it.each([
    ["manager", IDs.manager],
    ["vice_president", IDs.vicePresident],
    ["president", IDs.president],
  ] as const)("%s 역할은 상세 readiness를 조회할 수 있다", async (role, id) => {
    const app = createTestApp({ actor: createActor(role, id) });

    const response = await app.request("/api/health/readiness");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-cache, must-revalidate",
    );
    const body = await readJson<{
      status: string;
      checks: Array<{ binding: string; detail: string }>;
    }>(response);
    expect(body.status).toBe("healthy");
    expect(body.checks).toEqual([
      expect.objectContaining({
        binding: "db",
        detail: "SELECT 1 succeeded",
      }),
    ]);
    expect(readCheckDepth()).toEqual({ depth: "deep" });
    expect(runInfrastructureHealthChecksMock).toHaveBeenCalledTimes(1);
  });

  it("공개 liveness는 짧은 시간 내 반복 호출에서 점검을 재실행하지 않는다", async () => {
    const app = createTestApp({ actor: null });

    await app.request("/health");
    await app.request("/health");

    expect(runInfrastructureHealthChecksMock).toHaveBeenCalledTimes(1);
  });

  // 다른 사이트의 링크도 로그인 쿠키를 싣는다. 이 점검은 D1·R2에 시험용 값을 쓴다.
  // ac.kr 은 공개 접미사라 학교의 다른 호스트는 모두 same-site 다.
  it.each(["cross-site", "same-site"])(
    "sec-fetch-site 가 %s 인 readiness 요청은 403이며 점검을 실행하지 않는다",
    async (secFetchSite) => {
      const app = createTestApp({ actor: createActor("manager", IDs.manager) });

      const response = await app.request("/api/health/readiness", {
        headers: { "sec-fetch-site": secFetchSite },
      });

      expect(response.status).toBe(403);
      await expectErrorCode(response, "FORBIDDEN");
      expect(runInfrastructureHealthChecksMock).not.toHaveBeenCalled();
    },
  );

  it.each(["none", "same-origin"])(
    "sec-fetch-site 가 %s 인 readiness 요청은 받는다",
    async (secFetchSite) => {
      const app = createTestApp({ actor: createActor("manager", IDs.manager) });

      const response = await app.request("/api/health/readiness", {
        headers: { "sec-fetch-site": secFetchSite },
      });

      expect(response.status).toBe(200);
    },
  );

  it("공개 liveness는 다시 점검하는 동안 온 요청에 직전 결과를 준다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const app = createTestApp({ actor: null });
    await app.request("/health");
    vi.setSystemTime(Date.now() + 11_000);

    let finishCheck = () => {};
    const report = await runInfrastructureHealthChecksMock();
    runInfrastructureHealthChecksMock.mockClear();
    runInfrastructureHealthChecksMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishCheck = () => resolve(report);
        }),
    );
    const refreshing = app.request("/health");
    await vi.waitFor(() => {
      expect(runInfrastructureHealthChecksMock).toHaveBeenCalledTimes(1);
    });
    const concurrent = await Promise.all([
      app.request("/health"),
      app.request("/health"),
    ]);
    finishCheck();

    expect(concurrent.map((response) => response.status)).toEqual([200, 200]);
    expect((await refreshing).status).toBe(200);
    expect(runInfrastructureHealthChecksMock).toHaveBeenCalledTimes(1);
  });
});
