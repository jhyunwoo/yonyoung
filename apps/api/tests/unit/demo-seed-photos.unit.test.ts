import { execFile } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = join(
  import.meta.dirname,
  "../../scripts/demo-seed/index.mjs",
);

/** 사진을 처음 받으려 할 때(폴더를 만든 뒤) 끝낸다. 네트워크를 쓰지 않는다. */
const EXIT_ON_FETCH = `data:text/javascript,${encodeURIComponent(
  "globalThis.fetch = () => process.exit(0);",
)}`;

describe("데모 시드의 사진 폴더", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "demo-seed-test-"));
    mkdirSync(join(root, "home"));
    mkdirSync(join(root, "tmp"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  // 임시 폴더는 같은 컴퓨터의 다른 사용자도 쓸 수 있어, 이름이 정해진 폴더에 심어 둔 파일이나
  // 심볼릭 링크를 그대로 읽고 쓰게 된다.
  it("--photos 를 빼면 임시 폴더가 아니라 사용자만 쓰는 홈 폴더에 둔다", async () => {
    await promisify(execFile)(
      process.execPath,
      ["--import", EXIT_ON_FETCH, SCRIPT, "--out", join(root, "out")],
      {
        env: {
          ...process.env,
          HOME: join(root, "home"),
          TMPDIR: join(root, "tmp"),
          DEMO_SIGNING_SECRET: "test-only-demo-signing-secret-0123456789",
        },
      },
    );

    const photos = join(root, "home", ".cache", "yonyoung-demo-photos");
    expect(readdirSync(join(root, "tmp"))).toEqual([]);
    expect(statSync(photos).mode & 0o777).toBe(0o700);
  });
});
