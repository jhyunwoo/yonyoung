// vinext 빌드 뒤 브라우저 소스맵을 Sentry 에 올리고 공개 자산에서 지운다.
// @sentry/nextjs 의 withSentryConfig 는 webpack/Turbopack 플러그인으로 이 일을 했지만 vinext(Vite)
// 빌드에서는 돌지 않는다. SENTRY_AUTH_TOKEN 이 없으면 올리지 않고 소스맵만 지운다.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ASSETS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.cloudflare/output/v1/workers/default/assets",
);

const runSentryCli = async (args) => {
  await promisify(execFile)("sentry-cli", args, { stdio: "inherit" });
};

const listSourcemaps = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".map"))
        .map((entry) => path.join(entry.parentPath, entry.name))
    : [];

/**
 * @param {{ assetsDir: string, env: Record<string, string | undefined>, run?: (args: string[]) => Promise<void> }} options
 */
export const finalizeClientSourcemaps = async ({
  assetsDir,
  env,
  run = runSentryCli,
}) => {
  if (env.SENTRY_AUTH_TOKEN) {
    await run(["sourcemaps", "inject", assetsDir]);
    await run([
      "sourcemaps",
      "upload",
      ...(env.SENTRY_ORG ? ["--org", env.SENTRY_ORG] : []),
      ...(env.SENTRY_PROJECT ? ["--project", env.SENTRY_PROJECT] : []),
      ...(env.SENTRY_RELEASE ? ["--release", env.SENTRY_RELEASE] : []),
      assetsDir,
    ]);
  }

  for (const file of listSourcemaps(assetsDir)) {
    fs.rmSync(file);
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await finalizeClientSourcemaps({ assetsDir: ASSETS_DIR, env: process.env });
}
