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

/** 어느 장을 보이는지. 전환(previous 가 있는 동안) 중에 누른 점은 pending 에 하나만 기억한다. */
type Position = {
  active: number;
  /** 들어오는 장 밑에 깔린 장. null 이면 전환 중이 아니다 */
  previous: number | null;
  /** 전환이 끝나면 넘어갈 장 */
  pending: number | null;
};

/** 다음 장으로 넘어간다. 전환 중이면 끝난 뒤에 넘어가도록 기억만 한다(반쯤 열린 장이 튀지 않게). */
const moveTo = (position: Position, next: number): Position => {
  if (position.previous !== null) {
    return { ...position, pending: next === position.active ? null : next };
  }
  if (next === position.active) {
    return position;
  }
  return { active: next, previous: position.active, pending: null };
};

/** 포스터를 받을 장 집합에 더한다. 이미 다 있으면 같은 집합을 돌려줘 다시 그리지 않는다. */
const withLoaded = (current: ReadonlySet<number>, indices: number[]) =>
  indices.every((index) => current.has(index))
    ? current
    : new Set([...current, ...indices]);

/**
 * 홈 히어로에서 고른 전시 여러 장을 7초마다 넘긴다.
 *
 * 장의 내용은 서버 컴포넌트가 그려 넘기고, 여기서는 어느 장을 보일지만 정한다. 모든 장을 한
 * 칸(grid 1/1)에 겹쳐 처음부터 그리므로 띠 높이는 가장 긴 장에 맞춰 정해지고 넘겨도 바뀌지 않는다
 * (CLS 0). 전환은 globals.css 의 "커튼 와이프"가 `data-hero-slide-state` 를 보고 그린다.
 *
 * 시간은 진행 막대의 CSS 애니메이션이 잰다 — 막대가 끝나면(animationend) 다음 장으로 간다.
 * 그래서 일시정지는 막대를 `animation-play-state: paused` 로 멈추는 것으로 충분하고, 다시
 * 움직이면 남은 시간부터 이어진다. 멈추는 까닭은 넷이다: 멈춤 버튼(다시 누를 때까지), 마우스
 * hover, 키보드 포커스(:focus-visible — 터치로 누른 뒤 남은 포커스로는 멈추지 않는다), 탭 숨김.
 * 멈춘 동안에는 장 목록을 aria-live="polite" 로 두어 점으로 넘긴 장을 화면 낭독기가 읽는다.
 *
 * 감소 모드에서는 막대와 멈춤 버튼이 숨겨져(motion-reduce:hidden) 저절로 넘기지 않는다. 점을
 * 눌러야만 넘어가므로 장 목록은 늘 polite 다.
 *
 * 첫 장 밖의 포스터는 lazy 이미지이고, 받을 차례가 아닌 장은 CSS 가 이미지를 숨겨(display:none)
 * 브라우저가 받지 않는다. 페이지 load 뒤에 다음 장을, 넘길 때마다 들어올 장과 그다음 장만 받는다.
 */
export default function HeroCarousel({ slides, titles }: HeroCarouselProps) {
  const count = slides.length;
  const [{ active, previous }, setPosition] = useState<Position>({
    active: 0,
    previous: null,
    pending: null,
  });
  // 포스터를 받을 장(첫 장은 서버가 priority 로 받는다).
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [stopped, setStopped] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const paused = stopped || hovered || focused || pageHidden;
  const rotating = !paused && !reduceMotion;

  useEffect(() => {
    const sync = () => setPageHidden(document.visibilityState === "hidden");
    // 백그라운드 탭으로 열렸으면 처음부터 멈춘다.
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  // 막대·버튼은 CSS 가 숨긴다. 여기서는 aria-live 를 정하려고 감소 모드만 안다.
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  // 첫 장(LCP)과 다투지 않도록 페이지 load 뒤에 다음 장 포스터를 받는다.
  useEffect(() => {
    const preloadNext = () => setLoaded((current) => withLoaded(current, [1 % count]));
    if (document.readyState === "complete") {
      const frame = requestAnimationFrame(preloadNext);
      return () => cancelAnimationFrame(frame);
    }
    window.addEventListener("load", preloadNext, { once: true });
    return () => window.removeEventListener("load", preloadNext);
  }, [count]);

  const goTo = (next: number) => {
    setPosition((position) => moveTo(position, next));
    // 들어올 장과 그다음 장의 포스터만 받아 둔다(건너뛴 사이 장은 받지 않는다).
    setLoaded((current) => withLoaded(current, [next, (next + 1) % count]));
  };

  const stateOf = (index: number): SlideState => {
    if (index === active) {
      return previous === null ? "current" : "entering";
    }
    return index === previous ? "under" : "hidden";
  };

  // 들어오는 장의 커튼이 다 열리면 밑에 깔린 장을 치우고, 그동안 누른 점이 있으면 그 장으로 간다.
  // 글·포스터의 애니메이션도 버블링되므로 장 자신의 애니메이션만 본다.
  const handleSlideAnimationEnd = (index: number) => (event: AnimationEvent) => {
    if (event.target === event.currentTarget && index === active) {
      setPosition((position) =>
        position.pending === null
          ? { ...position, previous: null }
          : moveTo({ ...position, previous: null, pending: null }, position.pending),
      );
    }
  };

  const handlePointerEnter = (event: PointerEvent) => {
    // 터치는 떼도 pointerleave 가 오지 않을 수 있어 마우스만 본다.
    if (event.pointerType === "mouse") {
      setHovered(true);
    }
  };

  // 키보드로 옮긴 포커스(:focus-visible)만 멈춘다. 터치 탭이나 마우스 클릭으로 남은 포커스까지
  // 멈추면 Android 에서 점을 한 번 누른 뒤로 영영 넘어가지 않는다.
  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    setFocused(event.target.matches(":focus-visible"));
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
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {/* 저절로 넘어가는 동안은 장마다 화면 낭독기가 읽지 않게 하고, 멈춘 동안에는 읽게 한다. */}
      <div
        className="grid"
        aria-live={rotating ? "off" : "polite"}
        data-testid="home-hero-carousel-slides"
      >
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
              data-hero-image={loaded.has(index) ? "load" : "defer"}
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
          {/* 저절로 넘기기를 멈추고 다시 시작한다(WCAG 2.2.2). 감소 모드에는 넘김이 없어 숨긴다. */}
          <button
            type="button"
            aria-label={stopped ? "자동 넘김 다시 시작" : "자동 넘김 멈추기"}
            className="group inline-flex h-11 w-11 items-center justify-center text-(--text-primary) hover:text-(--text-muted) focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-(--text-primary) motion-reduce:hidden"
            data-testid="home-hero-carousel-toggle"
            onClick={() => setStopped((value) => !value)}
          >
            <svg
              aria-hidden
              viewBox="0 0 10 10"
              className="size-2.5 fill-current transition-colors duration-200"
            >
              {stopped ? (
                <path d="M2 1 L9 5 L2 9 Z" />
              ) : (
                <>
                  <rect x="2" y="1" width="2" height="8" />
                  <rect x="6" y="1" width="2" height="8" />
                </>
              )}
            </svg>
          </button>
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
