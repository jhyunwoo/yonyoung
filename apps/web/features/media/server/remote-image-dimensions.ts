import "server-only";
import { cacheLife } from "next/cache";
import { isCloudflareReservedPath } from "@/features/media/model/cloudflare-image-loader";
import type { ImageDimensions } from "@/features/media/model/parse-image-dimensions";
import { parseImageDimensions } from "@/features/media/model/parse-image-dimensions";
import { logger } from "@/server/observability/logger";

/**
 * 크기가 저장되지 않은 원격 이미지(전시 포스터 등)의 픽셀 크기를 서버에서 읽는다.
 *
 * 파일 전체를 받지 않고 앞부분만 받아 헤더를 읽는다(`parse-image-dimensions.ts`).
 * JPEG 는 EXIF·ICC 같은 메타데이터 뒤에 크기가 오고, 디자인 도구가 내보낸 파일은 그
 * 메타데이터가 수십~수백 KB 가 되기도 해서 상한을 넉넉히 두되, 받는 도중에 크기를 읽으면
 * 곧바로 연결을 끊는다. 보통은 첫 조각에서 끝난다.
 */
const PROBE_MAX_BYTES = 256 * 1024;

const PROBE_FETCH_TIMEOUT_MS = 5_000;

/**
 * 성공한 크기의 캐시 수명. 포스터를 바꾸면 URL(오브젝트 키)이 바뀌므로 같은 URL 의 크기는
 * 변하지 않는다. 목록(`public-read-service.ts`)과 같은 `days`라 라우트의 App Shell 에 들어간다.
 */
const PROBE_CACHE_PROFILE = "days";

/**
 * 일시 실패(네트워크 오류·타임아웃·5xx·408·429)의 캐시 수명. 짧아야 일시적인 CDN 장애가
 * 굳지 않는다. `seconds`는 프리렌더에서 동적 입력으로 취급되므로 `minutes`다
 * (`features/seo/server/og-cover-image.ts`와 같은 이유).
 */
const PROBE_TRANSIENT_FAILURE_CACHE_PROFILE = "minutes";

/**
 * 다시 받아도 같을 실패(그 밖의 4xx, 바이트는 받았지만 크기를 읽지 못함)의 캐시 수명.
 * 라우트의 재생성 주기는 안의 가장 짧은 `cacheLife`를 따르므로, 포스터 하나가 영구히
 * 실패한다고 목록 전체가 분마다 다시 만들어지지 않게 길게 둔다. 같은 URL 의 바이트는
 * 바뀌지 않지만, 업로드 직후 아직 없는 오브젝트 같은 경우가 풀리도록 `days`보다는 짧게.
 */
const PROBE_PERMANENT_FAILURE_CACHE_PROFILE = "hours";

/** 요청을 다시 보내도 결과가 같을 HTTP 상태인지. 4xx 중 408·429 는 일시적이다. */
const isPermanentHttpFailure = (status: number): boolean =>
  status >= 400 && status < 500 && status !== 408 && status !== 429;

const PUBLIC_MEDIA_PATH_PREFIX = "/api/public/media/";

const parseHttpUrl = (value: string, base?: string): URL | null => {
  try {
    const url = base ? new URL(value, base) : new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
};

/**
 * 크기를 읽으러 갈 URL 을 고른다. 애플리케이션이 관리하는 미디어만 허용한다(SSRF 방지).
 *
 * - 공개 미디어 프록시 URL(`/api/public/media/<key>?sig=…`)은 CDN 이 설정돼 있으면 같은
 *   오브젝트의 R2 커스텀 도메인 직접 URL 로 바꾼다. 프록시는 Range 를 지원하지 않고 오리진을
 *   거치지만, R2 커스텀 도메인은 엣지에서 Range 요청을 받는다. 이미지 로더
 *   (`cloudflare-image-loader.ts`)가 변환 원본으로 쓰는 경로와 같다. 실제로 받는 곳은 CDN
 *   오리진뿐이므로 프록시 URL 의 호스트는 묻지 않는다.
 * - CDN 이 없으면 사이트 오리진의 프록시 URL 만 그대로 받는다.
 * - CDN 오리진의 직접 URL(레거시)은 변환 경로(`/cdn-cgi/`)가 아니면 그대로 받는다.
 * - 그 밖의 호스트는 `null`.
 */
export const resolveImageProbeUrl = (
  src: string,
  options: {
    siteUrl: string | null | undefined;
    cdnBaseUrl: string | null | undefined;
  },
): string | null => {
  const siteOrigin = options.siteUrl?.trim()
    ? (parseHttpUrl(options.siteUrl.trim())?.origin ?? null)
    : null;
  const cdnBase = options.cdnBaseUrl?.trim()
    ? parseHttpUrl(options.cdnBaseUrl.trim())
    : null;
  const cdnBaseUrl = cdnBase ? cdnBase.toString().replace(/\/+$/, "") : null;

  const candidate = parseHttpUrl(src, siteOrigin ?? undefined);
  if (!candidate) {
    return null;
  }

  if (candidate.pathname.startsWith(PUBLIC_MEDIA_PATH_PREFIX)) {
    const objectPath = candidate.pathname.slice(PUBLIC_MEDIA_PATH_PREFIX.length);
    if (!objectPath || isCloudflareReservedPath(objectPath)) {
      return null;
    }
    if (cdnBaseUrl) {
      // pathname 은 이미 세그먼트별로 인코딩돼 있어 그대로 붙인다(로더와 같은 규칙).
      return `${cdnBaseUrl}/${objectPath}`;
    }
    return siteOrigin && candidate.origin === siteOrigin ? candidate.toString() : null;
  }

  if (
    cdnBase &&
    candidate.origin === cdnBase.origin &&
    !isCloudflareReservedPath(candidate.pathname)
  ) {
    return candidate.toString();
  }

  return null;
};

/** 본문을 조각마다 이어 붙이며 크기를 읽고, 읽히면(또는 상한에 닿으면) 연결을 끊는다. */
const readDimensionsFromStream = async (
  body: ReadableStream<Uint8Array>,
): Promise<ImageDimensions | null> => {
  const reader = body.getReader();
  let buffer = new Uint8Array(0);

  try {
    while (buffer.length < PROBE_MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      const next = new Uint8Array(buffer.length + value.length);
      next.set(buffer);
      next.set(value, buffer.length);
      buffer = next;

      const dimensions = parseImageDimensions(buffer);
      if (dimensions) {
        return dimensions;
      }
    }
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
};

/**
 * 반드시 `"use cache"` 안에서 받는다. 이 결과를 쓰는 목록 페이지는 `instant = true` 라
 * 캐시되지 않은 I/O 가 있으면 빌드가 깨지고, 프리렌더의 두 번째 실행에서 다시 네트워크를 타면
 * `used IO that was not cached` 오류가 난다. 그래서 실패도 던지지 않고 `null`을 캐시한다
 * (일시 실패는 짧게, 다시 해도 같을 실패는 길게).
 */
const fetchImageDimensions = async (
  targetUrl: string,
): Promise<ImageDimensions | null> => {
  "use cache";

  // 실패 원인을 알기 전(네트워크 오류·타임아웃)은 일시 실패로 본다.
  let failureCacheProfile:
    | typeof PROBE_TRANSIENT_FAILURE_CACHE_PROFILE
    | typeof PROBE_PERMANENT_FAILURE_CACHE_PROFILE =
    PROBE_TRANSIENT_FAILURE_CACHE_PROFILE;

  // 리다이렉트는 따라가지 않는다 — 신뢰한 호스트가 다른 호스트로 보내면 검증을 우회한다.
  try {
    const response = await fetch(targetUrl, {
      headers: { Range: `bytes=0-${PROBE_MAX_BYTES - 1}` },
      redirect: "error",
      // 헤더뿐 아니라 본문을 읽는 동안에도 걸리도록 요청 전체에 시간 제한을 건다.
      signal: AbortSignal.timeout(PROBE_FETCH_TIMEOUT_MS),
    });

    // Range 를 지원하면 206, 무시하면 200 으로 전체를 보낸다(앞부분만 읽고 끊는다).
    if (!response.ok || !response.body) {
      // 읽지 않을 본문은 취소해 연결을 돌려준다.
      await response.body?.cancel().catch(() => {});
      if (isPermanentHttpFailure(response.status)) {
        failureCacheProfile = PROBE_PERMANENT_FAILURE_CACHE_PROFILE;
      }
      throw new Error(`HTTP ${response.status}`);
    }

    const dimensions = await readDimensionsFromStream(response.body);
    if (!dimensions) {
      failureCacheProfile = PROBE_PERMANENT_FAILURE_CACHE_PROFILE;
      throw new Error("Unrecognized image header");
    }

    cacheLife(PROBE_CACHE_PROFILE);
    return dimensions;
  } catch (error) {
    logger.warn({
      event: "media.image_dimensions.read_fallback",
      route: targetUrl,
      method: "GET",
      error: {
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });

    // Next 가 만드는 `cacheLife` 타입은 프로필 이름마다 따로 오버로드라 유니언을 넘길 수 없다.
    if (failureCacheProfile === PROBE_PERMANENT_FAILURE_CACHE_PROFILE) {
      cacheLife(PROBE_PERMANENT_FAILURE_CACHE_PROFILE);
    } else {
      cacheLife(PROBE_TRANSIENT_FAILURE_CACHE_PROFILE);
    }
    return null;
  }
};

/**
 * 원격 이미지의 픽셀 크기. 허용되지 않은 URL 이거나 읽지 못하면 `null`.
 *
 * 빌드 시점에 이미지 호스트가 닿지 않는 경우(E2E 의 mock 호스트, 네트워크 단절)에도
 * 빌드를 깨뜨리지 않도록 실패는 언제나 `null` 이다.
 */
export const readRemoteImageDimensions = async (
  src: string | null | undefined,
): Promise<ImageDimensions | null> => {
  if (!src) {
    return null;
  }

  const targetUrl = resolveImageProbeUrl(src, {
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
    cdnBaseUrl: process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL,
  });
  if (!targetUrl) {
    return null;
  }

  return fetchImageDimensions(targetUrl);
};
