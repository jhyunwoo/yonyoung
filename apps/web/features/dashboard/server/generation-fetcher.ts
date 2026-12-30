import "server-only";
import { z } from "zod";
import { cacheLife, cacheTag } from "next/cache";
import { CACHE_TAGS } from "@/server/cache/tags";
import {
  freshPublicReadHeaders,
  toFreshPublicReadPath,
} from "@/server/http/fresh-public-read";
import { HonoApiError, honoRequest } from "@/server/http/hono-client";
import { logger } from "@/server/observability/logger";
import { apiGenerationSchema } from "@yonyoung/contracts/schemas";
import type { ApiGeneration } from "@yonyoung/contracts";

const PUBLIC_GENERATIONS_PATH = "/api/public/generations";

const GENERATIONS_READ_TIMEOUT_MS = 10_000;

/**
 * 성공한 목록의 캐시 수명. 대시보드 쓰기는 `admin:generations` 태그를 `updateTag`로 버리지만
 * MCP 도구는 API로 기수를 직접 바꿔 이 태그를 거치지 않으므로, 만료가 길면 안 된다.
 * 그래서 이전과 같은 기본 프로필(15분 재검증)을 유지한다.
 */
const GENERATIONS_CACHE_PROFILE = "default";

/**
 * 실패(빈 목록)의 캐시 수명. 짧아야 일시적인 API 장애가 빈 기수 목록으로 굳지 않는다.
 * `seconds`는 프리렌더에서 동적 입력으로 취급되므로 `minutes`다(`og-cover-image.ts`와 같은 이유).
 */
const GENERATIONS_FAILURE_CACHE_PROFILE = "minutes";

const readGenerations = async (): Promise<{
  ok: boolean;
  generations: ApiGeneration[];
}> => {
  "use cache";

  cacheTag(CACHE_TAGS.admin.generations);

  try {
    const generations = await honoRequest({
      path: toFreshPublicReadPath(PUBLIC_GENERATIONS_PATH),
      method: "GET",
      headers: freshPublicReadHeaders(),
      responseSchema: z.array(apiGenerationSchema),
      timeoutMs: GENERATIONS_READ_TIMEOUT_MS,
    });

    cacheLife(GENERATIONS_CACHE_PROFILE);
    return { ok: true, generations };
  } catch (error) {
    logger.warn({
      event: "dashboard.generations.read_fallback",
      route: PUBLIC_GENERATIONS_PATH,
      method: "GET",
      status: error instanceof HonoApiError ? error.status : 500,
      error: {
        code: error instanceof HonoApiError ? error.code : undefined,
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });

    cacheLife(GENERATIONS_FAILURE_CACHE_PROFILE);
    return { ok: false, generations: [] };
  }
};

/** 읽지 못하면 빈 목록이다. 기수가 없는 것과 구분해야 하면 `hasGenerationsReadFailed`를 쓴다. */
export const fetchGenerationsFromServer = async (): Promise<ApiGeneration[]> =>
  (await readGenerations()).generations;

export const hasGenerationsReadFailed = async (): Promise<boolean> =>
  !(await readGenerations()).ok;
