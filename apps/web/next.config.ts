import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import {
  IMAGE_DEVICE_SIZES,
  IMAGE_SIZES,
} from "./features/media/model/cloudflare-image-loader";

const isProduction = process.env.NODE_ENV === "production";
// 데모 사이트는 가짜 부원과 전시를 보여 주므로 검색에 나오지 않게 한다. robots.txt 로 막으면 로봇이
// 이 헤더를 읽지 못해 주소만 검색에 남을 수 있으니, 크롤링은 두고 헤더로 알린다.
const isDemoSite =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() === "https://dev.yonyoung.moveto.kr";
const DEFAULT_PUBLIC_MEDIA_IMAGE_ORIGINS = [
  "https://yonyoung.yonsei.ac.kr",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
] as const;
type RemoteImagePattern = {
  protocol: "http" | "https";
  hostname: string;
  pathname: string;
  port?: string;
};
// Cloudflare Web Analytics: 존에서 자동으로 넣는 비콘 스크립트와 그 전송 주소. 예전에는 CSP 가
// 막아 비콘이 매번 실패했다.
const CLOUDFLARE_WEB_ANALYTICS_SCRIPT = "https://static.cloudflareinsights.com";
const CLOUDFLARE_WEB_ANALYTICS_ENDPOINT = "https://cloudflareinsights.com";
const CSP_CONNECT_SOURCES = [
  "'self'",
  "https://*.r2.cloudflarestorage.com",
  CLOUDFLARE_WEB_ANALYTICS_ENDPOINT,
];
// Permit only the configured ingest origin; never widen connect-src to all HTTPS.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  // 잘못된 DSN 하나로 설정 로드(=빌드 전체)가 실패하지 않게 한다. 이 경우 Sentry 전송만 CSP로 막힌다.
  try {
    CSP_CONNECT_SOURCES.push(new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin);
  } catch {
    console.warn(
      "[next.config] NEXT_PUBLIC_SENTRY_DSN is not a valid URL; skipping CSP entry.",
    );
  }
}

const buildPublicMediaRemotePatterns = (): RemoteImagePattern[] => {
  const candidateOrigins = new Set<string>(DEFAULT_PUBLIC_MEDIA_IMAGE_ORIGINS);
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();

  if (configuredSiteUrl) {
    candidateOrigins.add(configuredSiteUrl);
  }

  return [...candidateOrigins].flatMap((origin) => {
    try {
      const url = new URL(origin);

      return [
        {
          protocol: url.protocol.replace(":", "") as "http" | "https",
          hostname: url.hostname,
          pathname: "/api/public/media/**",
          ...(url.port ? { port: url.port } : {}),
        },
      ];
    } catch {
      return [];
    }
  });
};

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
  // 이미지 출처는 실제 사용하는 호스트로 한정한다:
  // 'self'(웹 프록시 미디어), data:/blob:(업로드 미리보기), R2 공개 도메인, 구글 프로필 이미지
  "img-src 'self' data: blob: https://storage.yonyoung.moveto.kr https://*.googleusercontent.com",
  "font-src 'self' data:",
  // 'unsafe-inline'은 cacheComponents(정적 프리렌더)와 nonce 기반 CSP가 호환되지 않아 유지한다.
  // 리치 텍스트는 서버에서 allowlist 필터(FilterXSS)로 정화되므로 실질 XSS 표면은 제한적이다.
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline' ${CLOUDFLARE_WEB_ANALYTICS_SCRIPT}${!isProduction ? " 'unsafe-eval'" : ""}`,
  `connect-src ${CSP_CONNECT_SOURCES.join(" ")}`,
  "worker-src 'self' blob:",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-site",
  },
  {
    key: "Origin-Agent-Cluster",
    value: "?1",
  },
];

const nextConfig: NextConfig = {
  experimental: {
    authInterrupts: true,
    // 루트 레이아웃이 둘이라 매칭되지 않는 주소에 쓸 404 는 app/global-not-found.tsx 뿐이다.
    globalNotFound: true,
  },
  /*
   * React Compiler 는 켜지 않는다 — 측정한 뒤 되돌린 결정이다.
   *
   * 실측(2026-08, 같은 머신, 콜드 빌드):
   *   끔        빌드 87.8s / 공개 `/` 151.8KB gz / 대시보드 212.0KB gz
   *   Babel     빌드 143.0s / 153.9KB / 216.4KB
   *   Rust 포트 빌드 113.6s / 153.9KB / 216.4KB
   *
   * 공개 라우트는 이미 클라이언트 컴포넌트를 아일랜드 몇 개로 줄여 둬서 자동
   * 메모이제이션이 줄일 리렌더가 거의 없는데, 번들은 확실히 늘고 빌드는 29~63%
   * 느려진다. 대시보드는 상태가 많아 이득이 있을 수 있지만 그것을 뒷받침하는
   * 런타임 측정이 아직 없다.
   *
   * 다시 켤 조건: 대시보드에서 리렌더/INP 개선이 실제로 측정되고, 그 이득이
   * 위 빌드 비용을 넘는다는 것이 확인될 때. 그때 Rust 포트가 Babel 보다 빠르므로
   * `reactCompiler: true` + `experimental.turbopackRustReactCompiler: true` 를
   * 함께 검토한다(16.3.x 의 소스맵 이슈 상태를 먼저 확인할 것).
   */
  cacheComponents: true,
  // Partial Prefetching (Next 16.3, cacheComponents 필수).
  // 링크마다 대상 라우트를 통째로 프리페치하지 않고 라우트당 App Shell 하나를 받아
  // 클라이언트에 캐시한다. 아카이브 목록은 카드 수십 개가 전부 같은
  // /archive/records/[id] 라우트를 가리키므로 프리페치 요청이 카드 수 → 1로 줄어든다.
  // generateStaticParams에 없는 id도 즉시 App Shell을 받는 ISR 동작의 전제 조건이기도 하다.
  partialPrefetching: true,
  poweredByHeader: false,
  // 메타 태그를 모두에게 <head> 에 넣어 보낸다(스트리밍 메타데이터 끄기). 기본값은 봇에게만 그렇게
  // 하는데, 새로 쓴 글은 첫 방문자의 응답이 캐시에 남는다. 그 방문자가 브라우저면 메타 태그가
  // <body> 에 든 HTML 을 카카오톡·네이버 봇도 받아 미리보기와 검색 정보가 비었다.
  htmlLimitedBots: /.*/,
  images: {
    // R2 미디어는 Cloudflare 엣지에서 변환한다 (features/media/model/cloudflare-image-loader.ts).
    // NEXT_PUBLIC_IMAGE_CDN_BASE_URL이 없거나 변환 대상이 아니면 원본 src를 그대로 반환한다.
    // custom loader 사용 중에는 /_next/image 엔드포인트가 생성되지 않는다.
    loader: "custom",
    loaderFile: "./features/media/model/cloudflare-image-loader.ts",
    // 이미지 1장당 생성되는 변환 후보 폭을 줄여 Cloudflare unique transformation 사용량을 억제한다.
    // 기본값은 3840/2048까지 포함해 4K 변환까지 만들어졌다.
    deviceSizes: [...IMAGE_DEVICE_SIZES],
    imageSizes: [...IMAGE_SIZES],
    // Next 이미지 설정의 기본 캐시 정책을 명시적으로 유지한다.
    minimumCacheTTL: 2678400,
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      ...buildPublicMediaRemotePatterns(),
      {
        protocol: "https",
        hostname: "storage.yonyoung.moveto.kr",
      },
      {
        protocol: "http",
        hostname: "storage.yonyoung.moveto.kr",
      },
      {
        protocol: "https",
        hostname: "*.yonyoung.moveto.kr",
      },
      {
        protocol: "https",
        hostname: "**.googleusercontent.com",
      },
    ],
  },
  async redirects() {
    return [
      {
        source: "/archive",
        destination: "/archive/records",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      ...(isDemoSite
        ? [
            {
              source: "/:path*",
              headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
            },
          ]
        : []),
      {
        source:
          "/:path((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
        headers: securityHeaders,
      },
      {
        // public/ 의 기본값 max-age=0 이면 로고와 아이콘을 페이지마다 재검증한다(SEO 감사). 파일명에 해시가 없어 배포 후 낡은 사본이 오래
        // 남지 않도록 1시간만 신선하게 두고, 그 뒤 하루는 쓰면서 뒤에서 갱신한다.
        source:
          "/:file(yonyoung-logo-black\\.png|yonyong-logo-white\\.png|apple-touch-icon\\.png|android-chrome-\\d+x\\d+\\.png|favicon-\\d+x\\d+\\.png)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=3600, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
    deleteSourcemapsAfterUpload: true,
  },
});
