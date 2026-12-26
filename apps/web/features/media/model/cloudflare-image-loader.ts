/**
 * next/image 전역 커스텀 로더 — R2 미디어를 Cloudflare 엣지에서 변환/전송합니다.
 *
 * 기존 경로는 브라우저 → 오리진(Dokploy) → sharp AVIF 인코딩 → /api/public/media
 * 프록시 → Worker → R2 였습니다. 오리진이 CDN 뒤에 있지 않아 변환이 단일 서버에서
 * 직렬 처리되고, 갤러리 한 페이지에 수십 장이 들어가면 콜드 상태에서 수 초~수십 초가
 * 걸렸습니다.
 *
 * 이 로더는 R2 커스텀 도메인(Cloudflare 존)의 Image Transformations를 사용해
 * 브라우저가 엣지에서 바로 변환본을 받도록 URL을 바꿉니다. 오리진 CPU 사용 없음.
 *
 * NEXT_PUBLIC_IMAGE_CDN_BASE_URL이 비어 있거나 R2 미디어가 아닌 src(로컬 /public
 * 자산, 구글 프로필 이미지 등)는 src를 **그대로** 반환합니다.
 *
 * `images.loader: "custom"`을 설정하면 Next.js는 /_next/image 엔드포인트를 아예
 * 제공하지 않습니다. 따라서 이 경로로 URL을 만들면 404가 되므로 절대 방출하지
 * 않습니다. 대신 변환 대상이 아닌 자산은 리사이즈 없이 원본을 그대로 서빙하며,
 * 그래서 public/ 로고는 표시 크기에 맞춰 미리 축소해 둡니다.
 */

/** DB에 저장된 공개 미디어 URL의 경로 접두사 (yonyoung-api의 presign.ts와 동일) */
const PUBLIC_MEDIA_PATH_PREFIX = "/api/public/media/";

const DEFAULT_QUALITY = 75;

export type ImageLoaderParams = {
  src: string;
  width: number;
  quality?: number;
};

export type CloudflareTransformOptions = {
  width: number;
  /** 지정하면 width와 함께 정확한 크기를 요구한다 (fit=cover와 같이 쓴다) */
  height?: number;
  quality?: number;
  /**
   * 기본 `auto` — Accept 헤더로 협상한다(브라우저에 AVIF/WebP를 준다).
   * `next/og`처럼 협상 없이 바이트를 직접 디코딩하는 소비자는 `jpeg`로 고정해야 한다.
   */
  format?: "auto" | "jpeg";
  /** 기본 `scale-down` — 원본보다 키우지 않는다. 고정 비율 카드는 `cover`로 채운다. */
  fit?: "scale-down" | "cover";
  /**
   * true 면 사이트와 같은 오리진의 상대 URL(`/cdn-cgi/image/<옵션>/<R2 절대 URL>`)을 만든다.
   * 브라우저가 이미지를 HTML 과 같은 연결로 받아, R2 도메인에 새 연결(DNS·TCP·TLS)을 열지 않는다.
   * 서버가 직접 받는 URL(OG 이미지)은 절대 URL 이어야 하므로 쓰지 않는다.
   */
  sameOrigin?: boolean;
};

/**
 * 운영 빌드에서만 "true" 다. 사이트 도메인(Cloudflare 존)의 Image Transformations 가 R2 커스텀
 * 도메인의 원본을 변환한다. 로컬 dev·e2e 에는 /cdn-cgi/image 가 없어 R2 도메인으로 직접 간다.
 */
const IMAGE_TRANSFORM_SAME_ORIGIN =
  process.env.NEXT_PUBLIC_IMAGE_TRANSFORM_SAME_ORIGIN === "true";

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

const resolveCdnOrigin = (cdnBaseUrl: string): string | null => {
  try {
    return new URL(cdnBaseUrl).origin;
  } catch {
    return null;
  }
};

/**
 * R2 오브젝트 경로가 아니라 Cloudflare 전용 경로(`/cdn-cgi/`)를 가리킬 수 있는지 봅니다. 공개 미디어
 * 주소의 키 자리에 이 경로를 넣으면 CDN 의 변환·진단 엔드포인트를 부르게 됩니다. 점 구간(`..`)은 붙인
 * 뒤에 줄어들어 그 경로로 갈 수 있고, 풀 수 없는 인코딩은 무엇을 가리키는지 알 수 없어 함께 거릅니다.
 */
export const isCloudflareReservedPath = (objectPath: string): boolean => {
  try {
    const decoded = decodeURIComponent(objectPath);
    return (
      /^[\\/]*cdn-cgi(?:[\\/]|$)/i.test(decoded) ||
      /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(decoded)
    );
  } catch {
    return true;
  }
};

/**
 * src에서 R2 오브젝트 경로를 추출합니다.
 *
 * pathname은 이미 세그먼트별로 퍼센트 인코딩된 상태이므로(api의 encodeKeyForPublicUrl)
 * 재인코딩하지 않고 그대로 잘라 씁니다. 이중 인코딩하면 R2에서 404가 납니다.
 */
const extractObjectPath = (src: string, cdnBaseUrl: string): string | null => {
  if (!src) {
    return null;
  }

  // 상대 경로 프록시 URL: /api/public/media/<key>?sig=...
  if (src.startsWith(PUBLIC_MEDIA_PATH_PREFIX)) {
    const objectPath = src.slice(PUBLIC_MEDIA_PATH_PREFIX.length).split(/[?#]/)[0];
    return objectPath || null;
  }

  // 그 외 상대 경로(/public 정적 자산 등)는 변환 대상이 아니다
  if (src.startsWith("/")) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }

  // 절대 프록시 URL: https://yonyoung.yonsei.ac.kr/api/public/media/<key>?sig=...
  if (url.pathname.startsWith(PUBLIC_MEDIA_PATH_PREFIX)) {
    const objectPath = url.pathname.slice(PUBLIC_MEDIA_PATH_PREFIX.length);
    return objectPath || null;
  }

  // 레거시 직접 URL: https://storage.yonyoung.moveto.kr/<key>
  const cdnOrigin = resolveCdnOrigin(cdnBaseUrl);
  if (cdnOrigin && url.origin === cdnOrigin) {
    const objectPath = url.pathname.replace(/^\/+/, "");
    return objectPath || null;
  }

  return null;
};

/**
 * buildCloudflareTransformUrl R2 미디어 src를 Cloudflare Image Transformations URL로 바꿉니다.
 * @param src 변환 대상 후보 URL입니다 (프록시 절대/상대 URL 또는 레거시 R2 직접 URL).
 * @param cdnBaseUrl 변환을 수행할 R2 커스텀 도메인 베이스 URL입니다.
 * @param options 변환 옵션입니다. metadata 제거와 한도 초과 시 원본 리다이렉트는 항상 적용됩니다.
 * @returns 변환 URL을 반환하고, 변환 대상이 아니거나 CDN이 설정되지 않았으면 null을 반환합니다.
 * @remarks next/image 로더와 OG 이미지 생성이 같은 경로 추출 규칙을 공유하도록 하는 진입점입니다.
 */
export const buildCloudflareTransformUrl = (
  src: string,
  cdnBaseUrl: string | null | undefined,
  options: CloudflareTransformOptions,
): string | null => {
  const normalizedBaseUrl = cdnBaseUrl?.trim()
    ? trimTrailingSlash(cdnBaseUrl.trim())
    : null;
  if (!normalizedBaseUrl) {
    return null;
  }

  const objectPath = extractObjectPath(src, normalizedBaseUrl);
  // 이미 변환 URL이면 다시 감싸지 않는다
  if (!objectPath || isCloudflareReservedPath(objectPath)) {
    return null;
  }

  const transformOptions = [
    `format=${options.format ?? "auto"}`,
    `fit=${options.fit ?? "scale-down"}`,
    // EXIF 제거, 한도 초과 시 원본으로 리다이렉트
    "metadata=none",
    "onerror=redirect",
    `width=${options.width}`,
    ...(options.height === undefined ? [] : [`height=${options.height}`]),
    `quality=${options.quality ?? DEFAULT_QUALITY}`,
  ].join(",");

  return options.sameOrigin
    ? `/cdn-cgi/image/${transformOptions}/${normalizedBaseUrl}/${objectPath}`
    : `${normalizedBaseUrl}/cdn-cgi/image/${transformOptions}/${objectPath}`;
};

/**
 * buildImageUrl 이미지 요청 URL을 생성합니다.
 * @param params next/image가 전달하는 src·width·quality 입력값입니다.
 * @param cdnBaseUrl Cloudflare 변환을 수행할 R2 커스텀 도메인 베이스 URL입니다. 비어 있으면 변환하지 않습니다.
 * @returns 브라우저가 실제로 요청할 이미지 URL을 반환합니다.
 * @remarks 환경 변수에 의존하지 않는 순수 함수라 단위 테스트에서 직접 호출합니다.
 */
export const buildImageUrl = (
  params: ImageLoaderParams,
  cdnBaseUrl: string | null | undefined,
): string => {
  return (
    buildCloudflareTransformUrl(params.src, cdnBaseUrl, {
      width: params.width,
      quality: params.quality,
    }) ?? params.src
  );
};

/**
 * cloudflareImageLoader next/image가 호출하는 전역 로더 진입점입니다.
 * @param params next/image가 전달하는 src·width·quality 입력값입니다.
 * @returns 브라우저가 실제로 요청할 이미지 URL을 반환합니다.
 * @remarks NEXT_PUBLIC_IMAGE_CDN_BASE_URL은 빌드 타임에 인라인되므로 값 변경 시 재빌드가 필요합니다.
 */
export default function cloudflareImageLoader(params: ImageLoaderParams): string {
  return buildImageUrl(params, process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL);
}

/**
 * 변환 후보 폭. next.config.ts 의 images.deviceSizes·imageSizes 도 이 값을 쓴다.
 * 750 은 흔한 모바일(폭 412 × DPR 1.75 ≈ 720)의 전면 사진과 카드(≈ 650)가 828 을 받지 않게 한다.
 */
export const IMAGE_DEVICE_SIZES = [640, 750, 828, 1080, 1440, 1920] as const;
export const IMAGE_SIZES = [128, 256, 384] as const;
const ALL_IMAGE_WIDTHS = [...IMAGE_SIZES, ...IMAGE_DEVICE_SIZES];

export type CdnImageInput = {
  src: string;
  width?: number;
  sizes?: string;
  fill?: boolean;
  quality?: number;
};

export type CdnImageAttributes = {
  src: string;
  srcSet: string;
  sizes: string | undefined;
};

const nearestConfiguredWidth = (target: number): number =>
  ALL_IMAGE_WIDTHS.find((width) => width >= target) ?? ALL_IMAGE_WIDTHS.at(-1)!;

/**
 * resolveCdnImageAttributes R2 이미지에 줄 `<img>` 의 src·srcSet·sizes 를 만듭니다.
 * @returns 변환 대상이 아니거나 CDN 이 설정되지 않았으면 null 을 반환합니다.
 * @remarks vinext 는 next.config 의 images.loaderFile 을 무시하고 로더를 폭 하나로만 불러
 * srcSet 을 만들지 않는다. 그래서 Next 의 전역 로더가 만들던 srcSet 을 여기서 같은 규칙으로 만든다:
 * sizes(또는 fill)가 있으면 모든 설정 폭의 w 서술자, 폭만 있으면 1x·2x 서술자. src 는 마지막 후보다.
 */
export const resolveCdnImageAttributes = (
  input: CdnImageInput,
  cdnBaseUrl: string | null | undefined,
  sameOrigin: boolean = IMAGE_TRANSFORM_SAME_ORIGIN,
): CdnImageAttributes | null => {
  const sizes = input.sizes ?? (input.fill ? "100vw" : undefined);
  const candidates: Array<[width: number, descriptor: string]> =
    sizes !== undefined || input.width === undefined
      ? ALL_IMAGE_WIDTHS.map((width) => [width, `${width}w`])
      : [
          [nearestConfiguredWidth(input.width), "1x"],
          [nearestConfiguredWidth(input.width * 2), "2x"],
        ];

  const entries: string[] = [];
  let src = "";
  for (const [width, descriptor] of candidates) {
    const url = buildCloudflareTransformUrl(input.src, cdnBaseUrl, {
      width,
      quality: input.quality,
      sameOrigin,
    });
    if (!url) {
      return null;
    }
    entries.push(`${url} ${descriptor}`);
    src = url;
  }

  return { src, srcSet: entries.join(", "), sizes };
};
