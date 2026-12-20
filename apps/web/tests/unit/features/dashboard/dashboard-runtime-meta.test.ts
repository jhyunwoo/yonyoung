import { afterEach, describe, expect, it, vi } from "vitest";

const { execFileMock, readFileMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  readFileMock: vi.fn(),
}));

vi.mock("node:child_process", () => ({ execFile: execFileMock }));
vi.mock("node:fs/promises", () => ({ readFile: readFileMock, stat: readFileMock }));

describe("readDashboardRuntimeMeta", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("빌드할 때 넣은 값을 그대로 돌려주고 요청 중에 git·파일을 읽지 않는다", async () => {
    const injected = {
      web: { version: "1.2.3", updatedAt: 1_700_000_000_000 },
      api: { version: "4.5.6", updatedAt: null },
    };
    vi.stubGlobal("__YONYOUNG_BUILD_META__", injected);
    const { readDashboardRuntimeMeta } = await import(
      "@/features/dashboard/server/dashboard-runtime-meta"
    );

    await expect(readDashboardRuntimeMeta()).resolves.toEqual(injected);
    expect(execFileMock).not.toHaveBeenCalled();
    expect(readFileMock).not.toHaveBeenCalled();
  });

  it("빌드 값이 없으면(테스트·dev) unknown/null 을 돌려준다", async () => {
    const { readDashboardRuntimeMeta } = await import(
      "@/features/dashboard/server/dashboard-runtime-meta"
    );

    await expect(readDashboardRuntimeMeta()).resolves.toEqual({
      web: { version: "unknown", updatedAt: null },
      api: { version: "unknown", updatedAt: null },
    });
  });
});
