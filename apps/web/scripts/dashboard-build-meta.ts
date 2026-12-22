import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type {
  DashboardRuntimeMeta,
  DashboardRuntimeProjectMeta,
} from "@/features/dashboard/server/dashboard-runtime-meta";

const execFileAsync = promisify(execFile);

const readPackageVersion = async (packageJsonPath: string): Promise<string> => {
  try {
    const packageJson = await readFile(packageJsonPath, "utf8");
    const parsed = JSON.parse(packageJson) as { version?: unknown };

    return typeof parsed.version === "string" && parsed.version.trim().length > 0
      ? parsed.version.trim()
      : "unknown";
  } catch {
    return "unknown";
  }
};

/** 모노레포라 저장소 전체가 아니라 프로젝트 디렉터리(`-- .`)의 마지막 커밋 시각을 읽는다. */
const readGitUpdatedAt = async (projectRoot: string): Promise<number | null> => {
  try {
    const { stdout } = await execFileAsync("git", [
      "-C",
      projectRoot,
      "log",
      "-1",
      "--format=%cI",
      "--",
      ".",
    ]);
    const timestampMs = Date.parse(stdout.trim());

    return Number.isFinite(timestampMs) ? timestampMs : null;
  } catch {
    return null;
  }
};

const readFileUpdatedAt = async (filePath: string): Promise<number | null> => {
  try {
    const packageStat = await stat(filePath);
    return Number.isFinite(packageStat.mtimeMs) ? packageStat.mtimeMs : null;
  } catch {
    return null;
  }
};

const readProjectMeta = async (
  projectRoot: string,
): Promise<DashboardRuntimeProjectMeta> => {
  const packageJsonPath = path.join(projectRoot, "package.json");
  const [version, gitUpdatedAt, fileUpdatedAt] = await Promise.all([
    readPackageVersion(packageJsonPath),
    readGitUpdatedAt(projectRoot),
    readFileUpdatedAt(packageJsonPath),
  ]);

  return {
    version,
    updatedAt: gitUpdatedAt ?? fileUpdatedAt,
  };
};

/**
 * 대시보드의 web·API 버전과 마지막 커밋 시각을 **빌드할 때** 읽는다(vite.config.ts의 define).
 * Worker에는 git·파일 시스템이 없으므로 요청 중에는 읽지 않는다.
 * git이나 apps/api가 없으면 각 값은 "unknown"/null로 남는다.
 */
export const readDashboardBuildMeta = async (
  webRoot: string,
): Promise<DashboardRuntimeMeta> => {
  const apiRoot = path.resolve(webRoot, "../api");
  const [web, api] = await Promise.all([
    readProjectMeta(webRoot),
    readProjectMeta(apiRoot),
  ]);

  return { web, api };
};
