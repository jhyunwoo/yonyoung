import type { Metadata, Viewport } from "next";
import "./globals.css";
import { type ReactNode, Suspense } from "react";
import Script from "next/script";
import localFont from "next/font/local";
import SiteHeader from "@/app/(home)/_components/site-header";
import SiteFooter from "@/app/(home)/_components/site-footer";
import PublicHeaderSafeArea from "@/app/(home)/_components/public-header-safe-area";
import { createPageMetadata } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import { WebVitalsReporter } from "@/app/_components/web-vitals-reporter";
import RevealObserver from "@/app/(home)/_components/reveal-observer";
import ImageSkeletonObserver from "@/app/(home)/_components/image-skeleton-observer";

/*
  라틴·숫자는 Instrument Sans(SIL OFL, _fonts/instrument-sans/OFL.txt), 한글은 Pretendard.

  Instrument Sans 파일은 라틴 서브셋이라 한글 글리프가 없다. 그래서 스택 맨 앞에 두면
  라틴만 이 서체로 그려지고 한글은 다음 후보인 Pretendard 로 자연스럽게 떨어진다.
  Pretendard 의 라틴은 Inter 라서, 이 순서를 뒤집으면 화면이 예전과 똑같아 보인다.

  next/font/local 을 쓰는 이유: 본문(400)과 제목·라벨(500)을 <link rel="preload"> 로 미리
  받고, 로딩 중에는 Arial 을 같은 폭으로 맞춘 대체 서체를 써서 글꼴이 바뀔 때 줄이 밀리지 않는다.
  700 은 로고 글자와 리치 텍스트의 굵은 글씨에만 쓰여 미리 받지 않는다(preload: false).
  preload 는 호출 단위라 700 을 따로 부르고, declarations 로 첫 호출과 같은 font-family 를
  쓰게 맞춘다 — 이름이 다르면 굵은 글씨가 Bold 파일이 아니라 Medium 을 합성한 모양이 된다.
  next/font 는 font-family 와 --font-instrument-sans 값을 const 이름(instrumentSans)으로 짓는다.
  첫 호출의 이름을 declarations 로 바꾸면 Turbopack 은 @font-face 이름만 바꾸고 변수는
  옛 이름을 가리켜 글꼴이 아예 안 걸린다. 그래서 첫 호출은 그대로 두고 700 쪽만 이름을
  맞춘다. **const 이름을 바꾸면 아래 declarations 값도 같이 바꿔야 한다.**
  대체 서체 메트릭은 첫 호출(Regular 기준) 것 하나만 만든다.
  이탤릭은 넣지 않았다 — 한글에는 이탤릭이 없고, 리치 텍스트의 <em> 정도만 쓰므로
  파일 세 개를 더 미리 받을 이유가 없다(브라우저가 기울임을 합성한다).
*/
const instrumentSans = localFont({
  src: [
    {
      path: "./_fonts/instrument-sans/InstrumentSans-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./_fonts/instrument-sans/InstrumentSans-Medium.woff2",
      weight: "500",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-instrument-sans",
  adjustFontFallback: "Arial",
});

const instrumentSansBold = localFont({
  src: [
    {
      path: "./_fonts/instrument-sans/InstrumentSans-Bold.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "swap",
  preload: false,
  // 이 변수는 쓰지 않는다. <html> 클래스에 붙여 이 @font-face 가 공개 라우트 CSS 에 실리게 할 뿐이다.
  variable: "--font-instrument-sans-bold",
  adjustFontFallback: false,
  declarations: [{ prop: "font-family", value: "instrumentSans" }],
});

const ROOT_FONT_FAMILY =
  'var(--font-instrument-sans), "Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

// 이미지가 별도 오리진(Cloudflare R2 커스텀 도메인)에서 오므로 연결을 미리 열어 둔다
const IMAGE_CDN_BASE_URL = process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL?.trim() || null;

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
    <html
      lang="ko"
      className={`${instrumentSans.variable} ${instrumentSansBold.variable}`}
      suppressHydrationWarning
    >
      <head>
        {IMAGE_CDN_BASE_URL ? (
          <>
            <link rel="preconnect" href={IMAGE_CDN_BASE_URL} crossOrigin="" />
            <link rel="dns-prefetch" href={IMAGE_CDN_BASE_URL} />
          </>
        ) : null}
        <Script src="/theme-init.js" strategy="beforeInteractive" />
      </head>
      <body
        className="min-h-screen bg-(--bg-primary) text-(--text-primary) antialiased"
        style={{ fontFamily: ROOT_FONT_FAMILY }}
      >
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
      </body>
    </html>
  );
}
