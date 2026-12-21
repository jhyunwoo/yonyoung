import type { Metadata, Viewport } from "next";
import "./globals.css";
import { type ReactNode, Suspense } from "react";
import { ThemeInitScript } from "@/app/_components/theme-init-script";
import SiteHeader from "@/app/(home)/_components/site-header";
import SiteFooter from "@/app/(home)/_components/site-footer";
import PublicHeaderSafeArea from "@/app/(home)/_components/public-header-safe-area";
import { createPageMetadata } from "@/features/seo/server/seo";
import { PAGE_SEO } from "@/features/seo/server/page-seo";
import { WebVitalsReporter } from "@/app/_components/web-vitals-reporter";
import RevealObserver from "@/app/(home)/_components/reveal-observer";
import ImageSkeletonObserver from "@/app/(home)/_components/image-skeleton-observer";

/*
  글꼴은 라틴·숫자·한글 모두 IBM Plex Sans KR(SIL OFL 1.1, public/fonts/ibm-plex-sans-kr/LICENSE.txt)
  하나다. @font-face 는 globals.css 가 import 하는 font-faces.css(`pnpm fonts:sync` 가 생성)에 있고,
  font-family 스택도 globals.css 의 body 에 있다.

  굵기마다 유니코드 범위로 나뉜 청크 94개 중 화면에 쓰인 것만 받는다. 그중 92번 청크는 영문
  대부분과 자주 쓰는 한글을 담고 있어 모든 공개 페이지가 400(본문)·500(제목·라벨)으로 쓴다.
  CSS 를 다 읽기 전에 받기 시작하도록 이 둘만 미리 받는다. 700 등 나머지는 필요할 때 받는다.
  패키지를 올리면 청크 번호가 바뀔 수 있으니 이 두 파일이 여전히 있는지 확인한다.
*/
const PRELOADED_FONT_FILES = [
  "/fonts/ibm-plex-sans-kr/IBMPlexSansKR-Regular-92.woff2",
  "/fonts/ibm-plex-sans-kr/IBMPlexSansKR-Medium-92.woff2",
];

// 이미지가 별도 오리진(Cloudflare R2 커스텀 도메인)에서 오면 연결을 미리 열어 둔다. 운영은 같은
// 오리진의 /cdn-cgi/image 로 받으므로(cloudflare-image-loader.ts) 열 연결이 없다.
const IMAGE_CDN_BASE_URL =
  process.env.NEXT_PUBLIC_IMAGE_TRANSFORM_SAME_ORIGIN === "true"
    ? null
    : process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL?.trim() || null;

// Cloudflare Web Analytics 비콘. 토큰은 공개 값이다. 스크립트·전송 주소는 next.config.ts 의 CSP 가 허용한다.
const CLOUDFLARE_WEB_ANALYTICS_BEACON = JSON.stringify({
  token: "b0a7565f7bfc4d88b21cae24e0ad5c48",
});

export const metadata: Metadata = createPageMetadata(PAGE_SEO.home);

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        {PRELOADED_FONT_FILES.map((href) => (
          <link
            key={href}
            rel="preload"
            href={href}
            as="font"
            type="font/woff2"
            crossOrigin=""
          />
        ))}
        {IMAGE_CDN_BASE_URL ? (
          <>
            {/* <img> 는 CORS 없이 받으므로 crossOrigin 을 붙이면 이 연결을 쓰지 못한다. */}
            <link rel="preconnect" href={IMAGE_CDN_BASE_URL} />
            <link rel="dns-prefetch" href={IMAGE_CDN_BASE_URL} />
          </>
        ) : null}
        <ThemeInitScript />
      </head>
      <body className="min-h-screen bg-(--bg-primary) text-(--text-primary) antialiased">
        <Suspense fallback={null}>
          <WebVitalsReporter />
        </Suspense>
        {/*
          예전에는 헤더 파일 전체가 클라이언트 컴포넌트라 여기서 Suspense 로 감싸고
          빈 자리표시자를 폴백으로 줬다. 그래서 App Shell 에 헤더가 아예 없었다.
          지금은 SiteHeader 가 서버 컴포넌트라 프레임과 로고가 셸에 그대로 들어가고,
          경계는 경로에 의존하는 내비 아일랜드에만 남아 있다(site-header.tsx 참고).
        */}
        <SiteHeader />
        <main>
          <PublicHeaderSafeArea>{children}</PublicHeaderSafeArea>
        </main>
        {/* 등장 애니메이션 트리거 — 공개 라우트 전체에서 옵저버는 이 하나뿐이다. */}
        <RevealObserver />
        {/* 이미지 로딩 스켈레톤 해제 — 이미지 장수와 무관하게 이것 하나뿐이다. */}
        <ImageSkeletonObserver />
        <Suspense fallback={null}>
          <SiteFooter />
        </Suspense>
        <script
          async
          type="module"
          src="https://static.cloudflareinsights.com/beacon.min.js"
          data-cf-beacon={CLOUDFLARE_WEB_ANALYTICS_BEACON}
        />
      </body>
    </html>
  );
}
