import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finalizeClientSourcemaps } from "@/scripts/upload-sourcemaps.mjs";

describe("finalizeClientSourcemaps", () => {
  let assetsDir: string;

  beforeEach(() => {
    assetsDir = fs.mkdtempSync(path.join(os.tmpdir(), "assets-"));
    fs.mkdirSync(path.join(assetsDir, "_next", "static"), { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "_next", "static", "a.js"), "code");
    fs.writeFileSync(path.join(assetsDir, "_next", "static", "a.js.map"), "{}");
  });

  afterEach(() => {
    fs.rmSync(assetsDir, { recursive: true, force: true });
  });

  it("SENTRY_AUTH_TOKEN 이 없으면 올리지 않고 공개 자산의 소스맵만 지운다", async () => {
    const run = vi.fn();

    await finalizeClientSourcemaps({ assetsDir, env: {}, run });

    expect(run).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(assetsDir, "_next", "static", "a.js.map"))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(assetsDir, "_next", "static", "a.js"))).toBe(true);
  });

  it("토큰이 있으면 debug id 를 넣고 Sentry 에 올린 뒤 소스맵을 지운다", async () => {
    const run = vi.fn(async () => {
      expect(fs.existsSync(path.join(assetsDir, "_next", "static", "a.js.map"))).toBe(
        true,
      );
    });

    await finalizeClientSourcemaps({
      assetsDir,
      env: {
        SENTRY_AUTH_TOKEN: "token",
        SENTRY_ORG: "org",
        SENTRY_PROJECT: "project",
        SENTRY_RELEASE: "rel-1",
      },
      run,
    });

    expect(run.mock.calls).toEqual([
      [["sourcemaps", "inject", assetsDir]],
      [
        [
          "sourcemaps",
          "upload",
          "--org",
          "org",
          "--project",
          "project",
          "--release",
          "rel-1",
          assetsDir,
        ],
      ],
    ]);
    expect(fs.existsSync(path.join(assetsDir, "_next", "static", "a.js.map"))).toBe(
      false,
    );
  });
});
