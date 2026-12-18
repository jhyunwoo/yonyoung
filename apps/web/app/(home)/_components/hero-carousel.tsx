"use client";

import {
  useEffect,
  useState,
  type AnimationEvent,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

/** 한 장을 보여 주는 시간. 새 장이 들어오는 전환도 이 안에 든다. */
const SLIDE_INTERVAL_MS = 7000;

type HeroCarouselProps = {
  /** 서버가 그린 장들. 첫 장이 LCP 다(`imagePriority`) */
  slides: ReactNode[];
  /** 점 버튼의 이름에 쓰는 장마다의 제목 */
  titles: string[];
};

/**
 * - current : 보이는 장(움직이지 않는다)
 * - entering: 커튼이 열리며 들어오는 장 — 맨 위
 * - under   : 방금까지 보이던 장. 들어오는 장 밑에 깔려 있다가 덮인다
 * - hidden  : 자리(높이)만 차지하고 보이지 않는다
 */
type SlideState = "current" | "entering" | "under" | "hidden";

/**
 * 홈 히어로에서 고른 전시 여러 장을 7초마다 넘긴다.
 *
 * 장의 내용은 서버 컴포넌트가 그려 넘기고, 여기서는 어느 장을 보일지만 정한다. 모든 장을 한
 * 칸(grid 1/1)에 겹쳐 처음부터 그리므로 띠 높이는 가장 긴 장에 맞춰 정해지고 넘겨도 바뀌지 않는다
 * (CLS 0). 전환은 globals.css 의 "커튼 와이프"가 `data-hero-slide-state` 를 보고 그린다.
 *
 * 시간은 진행 막대의 CSS 애니메이션이 잰다 — 막대가 끝나면(animationend) 다음 장으로 간다.
 * 그래서 일시정지는 막대를 `animation-play-state: paused` 로 멈추는 것으로 충분하고, 다시
 * 움직이면 남은 시간부터 이어진다. 감소 모드에서는 막대가 숨겨져(motion-reduce:hidden) 저절로
 * 넘기지 않는다. 점을 눌러야만 넘어간다.
 *
 * 첫 장 밖의 포스터는 lazy 이미지이고, 받을 차례가 아닌 장은 CSS 가 이미지를 숨겨(display:none)
 * 브라우저가 받지 않는다. 페이지 load 뒤에 다음 장을, 넘길 때마다 그다음 장을 받아 둔다.
 */
export default function HeroCarousel({ slides, titles }: HeroCarouselProps) {
  const count = slides.length;
  const [{ active, previous }, setPosition] = useState<{
    active: number;
    previous: number | null;
  }>({ active: 0, previous: null });
  // 이 순번까지의 장은 포스터를 받는다(첫 장은 서버가 priority 로 받는다).
  const [loadedUntil, setLoadedUntil] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const paused = hovered || focused || pageHidden;

  useEffect(() => {
    const sync = () => setPageHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  // 첫 장(LCP)과 다투지 않도록 페이지 load 뒤에 다음 장 포스터를 받는다.
  useEffect(() => {
    const preloadNext = () => setLoadedUntil((value) => Math.max(value, 1));
    if (document.readyState === "complete") {
      const frame = requestAnimationFrame(preloadNext);
      return () => cancelAnimationFrame(frame);
    }
    window.addEventListener("load", preloadNext, { once: true });
    return () => window.removeEventListener("load", preloadNext);
  }, []);

  const goTo = (next: number) => {
    if (next === active) {
      return;
    }
    setPosition({ active: next, previous: active });
    // 들어올 장과 그다음 장의 포스터를 받아 둔다.
    setLoadedUntil((value) => Math.max(value, Math.min(next + 1, count - 1)));
  };

  const stateOf = (index: number): SlideState => {
    if (index === active) {
      return previous === null ? "current" : "entering";
    }
    return index === previous ? "under" : "hidden";
  };

  // 들어오는 장의 커튼이 다 열리면 밑에 깔린 장을 치운다. 글·포스터의 애니메이션도 버블링되므로
  // 장 자신의 애니메이션만 본다.
  const handleSlideAnimationEnd = (index: number) => (event: AnimationEvent) => {
    if (event.target === event.currentTarget && index === active) {
      setPosition((position) => ({ ...position, previous: null }));
    }
  };

  const handlePointerEnter = (event: PointerEvent) => {
    // 터치는 떼도 pointerleave 가 오지 않을 수 있어 마우스만 본다.
    if (event.pointerType === "mouse") {
      setHovered(true);
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocused(false);
    }
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="홈 전시"
      className="bg-(--bg-secondary)"
      data-testid="home-hero-carousel"
      data-paused={paused ? "" : undefined}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={handleBlur}
    >
      {/* 저절로 넘어가는 동안 장마다 화면 낭독기가 읽지 않게 한다. */}
      <div className="grid" aria-live="off">
        {slides.map((slide, index) => {
          const isActive = index === active;
          return (
            <div
              key={index}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} / ${count}`}
              aria-hidden={isActive ? undefined : true}
              inert={!isActive}
              // 장 안의 링크가 칸 높이를 다 채워야 밑에 깔린 장이 비쳐 보이지 않는다.
              className="hero-carousel-slide grid min-w-0 [grid-area:1/1]"
              data-hero-slide-state={stateOf(index)}
              data-hero-image={index <= loadedUntil ? "load" : "defer"}
              data-testid={`home-hero-slide-${index}`}
              onAnimationEnd={handleSlideAnimationEnd(index)}
            >
              {slide}
            </div>
          );
        })}
      </div>

      <div className="public-container pb-4 md:pb-6">
        {/* 남은 시간. 감소 모드에서는 저절로 넘기지 않으므로 숨긴다. */}
        <div
          className="h-0.5 overflow-hidden bg-(--surface-border) motion-reduce:hidden"
          aria-hidden
        >
          <span
            key={active}
            className="hero-carousel-progress block h-full bg-(--text-primary)"
            style={{
              animationDuration: `${SLIDE_INTERVAL_MS}ms`,
              animationPlayState: paused ? "paused" : "running",
            }}
            data-testid="home-hero-carousel-progress"
            onAnimationEnd={() => goTo((active + 1) % count)}
          />
        </div>
        <div className="-ml-3.5 flex flex-wrap">
          {titles.map((title, index) => {
            const isActive = index === active;
            return (
              <button
                key={index}
                type="button"
                aria-label={`${index + 1}번째 전시 보기: ${title}`}
                aria-current={isActive ? "true" : undefined}
                className="group inline-flex h-11 w-11 items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-(--text-primary)"
                data-testid={`home-hero-carousel-dot-${index}`}
                onClick={() => goTo(index)}
              >
                <span
                  aria-hidden
                  className={`size-2 rounded-full border border-(--text-primary) transition-colors duration-200 ${
                    isActive ? "bg-(--text-primary)" : "group-hover:bg-(--text-muted)"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
