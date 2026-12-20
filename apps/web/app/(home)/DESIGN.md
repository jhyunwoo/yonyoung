---
version: beta
name: 연영회 공개 사이트 (YonYoung Public)
description: 연세대학교 중앙사진동아리 연영회 공개 사이트의 디자인 시스템. 매그넘 포토스 갤러리의 글꼴 위계와 사진 배치를 기준으로 한 "사진이 여는 페이지" — 전면 사진 히어로, 사진·글 행과 캡션 격자, 상자 대신 여백, IBM Plex Sans KR, 500 굵기 제목과 대문자 라틴 eyebrow, 무채색 잉크 하나.
colors:
  # ── 배경 ──
  bg-primary: "#ffffff" # 페이지 바탕
  bg-secondary: "#f7f9fc" # 한 단계 눌린 넓은 영역
  # ── 표면 ──
  surface-elevated: "#ffffff" # 카드 / 패널 / 헤더
  surface-muted: "#f2f5fb" # 카드 안의 눌린 블록, hover 바탕, 스켈레톤
  # ── 선 ──
  surface-border: "#bfbfbf" # 장식용 1px 헤어라인 (비강조)
  surface-strong-border: "#333333" # 구조용 1px 테두리 (강조 · 기본 카드)
  # ── 잉크 ──
  text-primary: "#2c3357" # 제목 · 본문 강조 (채도 낮은 남색)
  text-secondary: "#4e556e" # 리치 텍스트 본문
  text-muted: "#666666" # 설명 · 메타 · eyebrow
  # ── 액션 ──
  accent: "#2c3357" # 유일한 채움 액션 (= text-primary 와 동일 색)
  accent-foreground: "#ffffff"
  # ── 푸터 (라이트/다크 무관하게 항상 어두움) ──
  footer-bg: "#1a1a1a"
  footer-text: "#ffffff"
  footer-muted: "#999999"
  # ── 그림자 색 ──
  shadow-strong: "rgba(44, 51, 87, 0.1)"

typography:
  # 글자 크기는 네 단계뿐이다 — ① title ② subheading ③ body ④ small.
  # label · eyebrow 는 ④ 와 같은 크기 · 행간에 굵기 · 대문자 · 자간만 다른 변형이다.
  title: # ①
    fontFamily: IBM Plex Sans KR
    fontSize: 2.25rem # md: 3rem
    fontWeight: 500
    lineHeight: 1.15
    letterSpacing: -0.01em
  subheading: # ②
    fontFamily: IBM Plex Sans KR
    fontSize: 1.5rem # md: 1.75rem
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: -0.01em
  body: # ③
    fontFamily: IBM Plex Sans KR
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.75
    letterSpacing: 0
  small: # ④
    fontFamily: IBM Plex Sans KR
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  label: # ④ 변형 — 버튼 · 내비
    fontFamily: IBM Plex Sans KR
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0.04em
  eyebrow: # ④ 변형 — 대문자 라틴 라벨
    fontFamily: IBM Plex Sans KR
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0.08em

rounded:
  none: 0px # 기본값 — 사진 · 버튼 · 패널 전부
  full: 9999px # 아이콘 버튼 · 상태 칩 · 아바타 전용

spacing:
  gutter: 20px # px-5 — public-container 모바일
  gutter-md: 40px # md:px-10
  gutter-xl: 64px # xl:px-16 (≥1440px 에서 콘텐츠 1312px)
  grid-x: 40px # gap-x-10 — 사진 격자 가로 간격
  grid-y: 56px # gap-y-14 (md: 64px) — 사진 격자 세로 간격
  row-gap: 64px # space-y-16 (md: 112px) — 사진·글 행 사이
  section-y: 64px # py-16 — SectionShell (md: 96px)
  editorial-y: 40px # py-10 — EditorialSection (md: 56px)

components:
  site-header:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    height: 72px # md: 80px
  nav-link:
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    underlineHeight: 2px
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    minHeight: 48px # md: 52px
    padding: "0 28px" # md: 0 40px
  button-outline:
    backgroundColor: "transparent"
    borderColor: "{colors.text-primary}"
    borderWidth: 2px
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    hoverBackgroundColor: "{colors.text-primary}"
    hoverTextColor: "{colors.bg-primary}"
  eyebrow:
    textColor: "{colors.text-muted}"
    typography: "{typography.eyebrow}"
    textTransform: uppercase
  section-shell:
    align: center
    headingTypography: "{typography.subheading}"
    descriptionTypography: "{typography.body}"
    padding: "64px 0" # md: 96px 0
  page-title-hero:
    align: center
    headingTypography: "{typography.title}"
    descriptionTypography: "{typography.body}"
    padding: "48px 0 56px" # md: 80px 0 80px
  editorial-section:
    columns: "4 / 8" # lg 이상, 그 아래는 위아래로 쌓음
    headingTypography: "{typography.subheading}"
  hero-feature:
    layouts: "cover | poster" # 가로 사진은 화면을 덮고, 세로 포스터는 자르지 않고 글 옆에 둔다
    height: "calc((100svh - 72px) * 0.86)" # cover. md: (100svh - 80px) × 0.86 — 첫 화면 아래 흰 바탕이 살짝 보이게
    overlayGradient: "linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.55) calc(100% - 8rem), transparent)" # cover
    posterBandMinHeight: "calc((100svh - 72px) * 0.86)" # poster 띠의 최소 높이. md: max(30rem, (100svh - 80px) × 0.86). 포스터는 띠 - 4rem(최대 56rem)을 채우고 옆 글 칸은 최소 18rem
    titleTypography: "{typography.title}" # <p>. poster 레이아웃은 {typography.subheading}
  image-with-text-row:
    mediaWidth: "58%" # portrait(포스터): 38% → lg 34%
    mediaAspectRatio: "3 / 2" # portrait: 2 / 3
    gap: "24px" # md: 48px, xl: 64px
    titleTypography: "{typography.subheading}"
  photo-caption-card:
    mediaAspectRatio: "3 / 2"
    titleTypography: "{typography.subheading}"
    metaTypography: "{typography.small}"
  hairline-list:
    topRuleColor: "{colors.surface-border}" # 머리선도 행 구분선과 같은 연한 헤어라인
    rowRuleColor: "{colors.surface-border}"
    rowPadding: "16px 0" # 계좌·사용처는 20px
  badge-status:
    typography: "{typography.eyebrow}"
    rounded: "{rounded.full}"
  site-footer:
    backgroundColor: "{colors.footer-bg}"
    textColor: "{colors.footer-text}"
    mutedColor: "{colors.footer-muted}"
    labelTypography: "{typography.eyebrow}"
---

> **적용 범위 — 반드시 먼저 읽을 것**
>
> 이 문서는 **`app/(home)` 공개 사이트에만** 적용된다.
> 저장소 루트의 `DESIGN.md`(Notion Analysis)는 **`app/(dashboard)` 관리자 화면**의 근거 문서다.
> 두 문서는 의도적으로 다른 디자인 언어를 기술하며, **서로 섞어 쓰면 안 된다.**
>
> |           | 이 문서 (공개 사이트)               | 루트 `DESIGN.md` (대시보드)      |
> | --------- | ----------------------------------- | -------------------------------- |
> | 글꼴      | IBM Plex Sans KR                    | IBM Plex Sans KR                 |
> | 모서리    | **0px** (각짐)                      | 8~16px (둥금)                    |
> | 구조 표현 | **여백**. 선은 목록의 가는 구분선뿐 | 그림자 + 헤어라인                |
> | 액센트    | 없음 — 잉크 남색 `#2c3357` 하나     | Notion 블루 `#0075de`            |
> | 바탕      | 순백 `#ffffff`                      | 웜 페이퍼 `#f6f5f4`              |
> | 제목 굵기 | 크기와 상관없이 **500**             | 항상 700                         |
> | 토큰 접두 | `--bg-*` `--surface-*` `--text-*`   | `--canvas` `--surface` `--ink-*` |
>
> 토큰 실체는 `app/(home)/globals.css`의 `:root` / `.dark` 블록이고, 반복되는 클래스 묶음은
> `app/(home)/_components/public-ui.ts` 에 있다. 이 문서와 코드가 어긋나면 **코드가 사실이고 이 문서가 갱신 대상**이다.
>
> 문서 마지막의 `Motion`, `Accessibility`, `Imagery`, `개편 기록` 섹션은 DESIGN.md 표준 스펙에는 없는 **프로젝트 확장 섹션**이다.

## Overview

연영회 공개 사이트는 **사진을 거는 벽**이다. UI가 색을 가지면 사진이 진다는 전제 하나로 전체 시각 언어가 결정되어 있다.

2026년 12월 개편에서 매그넘 포토스 갤러리 페이지의 **글꼴 위계와 사진 배치**를 기준으로 삼았다(구조와 수치만 참고했고 사진·글·유료 글꼴은 가져오지 않았다). 바뀐 핵심은 세 가지다.

1. **사진이 화면을 연다.** 홈은 노출 중인 전시의 사진 한 장이 헤더 아래 화면 전체를 채운다. 목록은 상자 안 썸네일이 아니라 큰 사진과 그 옆·아래의 짧은 글로 읽힌다.
2. **상자를 걷어 냈다.** 카드의 1px 테두리, 그림자, 둥근 모서리, 왼쪽 강조 바가 없다. 덩어리는 **여백**이 나누고, 선은 목록의 행을 나누는 가는 구분선으로만 남았다.
3. **글꼴은 하나의 목소리.** 라틴·숫자·한글 모두 IBM Plex Sans KR. 제목은 크기와 상관없이 500, 본문은 400, 라벨과 버튼은 500 대문자다.

바탕은 순백이고 잉크는 채도를 거의 뺀 남색(`{colors.text-primary}` #2c3357) 한 종류다. 이 남색은 제목 색이자 유일한 채움 버튼 색(`{colors.accent}`)이다. 강조는 색이 아니라 **크기와 여백, 채움 여부**가 만든다.

**핵심 특징**

- 전면 사진 히어로와 "사진 한쪽 · 글 한쪽" 행, 사진 아래 캡션 격자
- 상자 없음 — 여백으로 나누고 목록만 가는 선으로 나눔
- 반경 0의 각진 기하. 원형은 아바타·아이콘 버튼·상태 칩뿐
- 제목 500 + 자간 −0.01em, 본문 400 + 넉넉한 행간(1.75)
- 14px 대문자 라틴 eyebrow가 블록의 머리, 그 아래 한글 제목
- 글자 크기는 네 단계뿐 — 제목 · 소제목 · 본문 · 작은 글씨
- 라이트/다크와 무관하게 **항상 어두운 푸터 밴드**
- 모션은 전부 `prefers-reduced-motion` 게이트 — 예외 없음

## Colors

색은 **CSS 변수로만** 참조한다. 위 프런트매터의 hex는 **라이트 모드 값**이며, 다크 값은 `.dark` 클래스가 같은 변수명으로 자동 교체한다. 따라서 컴포넌트 코드에는 **hex를 절대 직접 쓰지 않는다** — `text-(--text-primary)` 처럼 변수를 참조하면 다크 대응이 공짜로 따라온다.

### 전체 토큰 표

| 토큰                             | 라이트              | 다크              | Tailwind 사용법                            | 용도                                        |
| -------------------------------- | ------------------- | ----------------- | ------------------------------------------ | ------------------------------------------- |
| `{colors.bg-primary}`            | `#ffffff`           | `#0d0f12`         | `bg-(--bg-primary)`                        | 페이지 최상위 바탕                          |
| `{colors.bg-secondary}`          | `#f7f9fc`           | `#12151a`         | `bg-(--bg-secondary)`                      | 넓은 영역을 한 단계 누를 때                 |
| `{colors.surface-elevated}`      | `#ffffff`           | `#171b21`         | `bg-(--surface-elevated)`                  | 카드 · 패널 · 헤더 · 드롭다운               |
| `{colors.surface-muted}`         | `#f2f5fb`           | `#1d232b`         | `bg-(--surface-muted)`                     | 카드 내부 눌린 블록 · hover 바탕 · 스켈레톤 |
| `{colors.surface-border}`        | `#bfbfbf`           | `#303845`         | `border-(--surface-border)`                | 흐린 헤어라인 (비강조 카드 · 구분선)        |
| `{colors.surface-strong-border}` | `#333333`           | `#465162`         | `border-(--surface-strong-border)`         | 구조 테두리 (기본 카드 · 버튼)              |
| `{colors.text-primary}`          | `#2c3357`           | `#f3f4f6`         | `text-(--text-primary)`                    | 제목 · 강조 본문 · 링크                     |
| `{colors.text-secondary}`        | `#4e556e`           | `#d2d7df`         | `text-(--text-secondary)`                  | 리치 텍스트 본문 (전시/활동 설명)           |
| `{colors.text-muted}`            | `#666666`           | `#a4acb8`         | `text-(--text-muted)`                      | 설명문 · 메타 · eyebrow                     |
| `{colors.accent}`                | `#2c3357`           | `#cfd6e2`         | `bg-(--accent)`                            | 유일한 채움 액션                            |
| `{colors.accent-foreground}`     | `#ffffff`           | `#11151b`         | `text-(--accent-foreground)`               | `accent` 위의 글자                          |
| `{colors.footer-bg}`             | `#1a1a1a`           | `#0b0d11`         | `bg-(--footer-bg)`                         | 푸터 밴드 (양 테마 모두 어두움)             |
| `{colors.footer-text}`           | `#ffffff`           | `#f3f4f6`         | `text-(--footer-text)`                     | 푸터 강조 글자                              |
| `{colors.footer-muted}`          | `#999999`           | `#97a0ad`         | `text-(--footer-muted)`                    | 푸터 본문 · 링크                            |
| `{colors.shadow-strong}`         | `rgba(44,51,87,.1)` | `rgba(0,0,0,.48)` | `shadow-[0_2px_10px_var(--shadow-strong)]` | 그림자 색                                   |

### 액센트에 대한 규칙

`{colors.accent}`와 `{colors.text-primary}`는 **라이트 모드에서 완전히 같은 값**(#2c3357)이다. 우연이 아니라 설계다.

- 이 사이트에는 "눈에 띄는 브랜드 색"이 없다. 강조는 **채움 여부**로만 표현된다.
- 다크 모드에서는 극성이 뒤집힌다 — `accent`가 밝은 회백(`#cfd6e2`), 그 위 글자가 어두워진다. 그래서 **`bg-(--accent)` 위 글자는 반드시 `text-(--accent-foreground)`**를 써야 한다. `text-white`를 하드코딩하면 다크 모드에서 흰 바탕에 흰 글자가 된다.

### 선 규칙

카드 테두리가 없어졌으므로 선은 **목록과 버튼에만** 남는다. 두 가지뿐이다.

- **`{colors.surface-border}` 선** — 목록의 1px 선 전부. 머리선(`border-t`)도 행 구분선(`border-b`)과 같은 연한 헤어라인이다. "진한 윗줄 + 연한 행 줄"로 나누지 않는다(클라이언트 피드백 — 기계로 찍은 듯한 인상). 장식이므로 이 선 하나에 인터랙션 경계를 맡기지 않는다.
- **`{colors.text-primary}` 선** — 보조 버튼(`button-outline`)의 2px 테두리와 글자 링크 밑줄. "누를 수 있다"를 알린다.

`{colors.surface-strong-border}`는 새 코드에서 쓰지 않는다(다크 대비 미달, 아래 표).

### 대비 (실측)

WCAG 기준 실측값이다. 모든 텍스트 조합은 AA(4.5:1)를 통과한다.

| 조합                                    | 라이트 | 다크     | 판정         |
| --------------------------------------- | ------ | -------- | ------------ |
| `text-primary` on `bg-primary`          | 12.22  | 17.44    | AA ✅        |
| `text-primary` on `surface-muted`       | 11.19  | 14.37    | AA ✅        |
| `text-secondary` on `surface-elevated`  | 7.37   | 11.95    | AA ✅        |
| `text-muted` on `bg-primary`            | 5.74   | 8.38     | AA ✅        |
| `text-muted` on `surface-muted`         | 5.26   | 6.91     | AA ✅        |
| `accent-foreground` on `accent`         | 12.22  | 12.53    | AA ✅        |
| `footer-muted` on `footer-bg`           | 6.11   | 7.36     | AA ✅        |
| `surface-strong-border` on `bg-primary` | 12.63  | **2.39** | 다크 ⚠️      |
| `surface-border` on `bg-primary`        | 1.84   | 1.62     | 장식 전용 ⚠️ |

**여기서 나오는 강제 규칙 두 가지:**

1. `{colors.surface-border}`는 라이트에서도 1.84:1이라 **비텍스트 3:1 요건을 만족하지 못한다.** 순수 장식용이다. **이 선 하나에만 의존해 인터랙티브 요소의 경계를 알리면 안 된다.**
2. `{colors.surface-strong-border}`는 **다크 모드에서 2.39:1**로 3:1에 미달한다. 그래서 보조 버튼의 테두리는 이 토큰이 아니라 **글자색(`--text-primary`)** 으로 그린다(`public-ui.ts`의 `buttonOutlineClass`). 토큰 값 자체를 올리는 일은 대시보드와 무관한 공개 사이트 토큰이라 별도로 결정한다.

### 상태 표시 — 무채색으로만

상태 칩(모집 예정/모집중/모집 마감, 협업 가능/불가)은 **색상 팔레트를 쓰지 않고 무채색 위계로** 구분한다. 사이트에서 색은 사진만 가진다.

| 상태                | 표현                                                                |
| ------------------- | ------------------------------------------------------------------- |
| 가장 알려야 할 상태 | 채움 — `border-(--accent) bg-(--accent) text-(--accent-foreground)` |
| 보통                | 테두리 — `border-(--text-primary) text-(--text-primary)`            |
| 끝났거나 불가       | 흐림 — `border-(--surface-border) text-(--text-muted)`              |

예전 원시 팔레트(`blue-50` / `emerald-50` / `slate-100` / `rose-50`)는 다크 변형이 없어 칩이 깨졌다. 전부 걷어 냈다.

## Typography

### 글꼴

```
"IBM Plex Sans KR", "IBM Plex Sans KR Fallback", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif
```

| 글꼴             | 맡는 글자               | 파일 · 라이선스                                                                                                       | 로딩                                                                                                                                                       |
| ---------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IBM Plex Sans KR | 라틴 · 숫자 · 한글 전부 | `public/fonts/ibm-plex-sans-kr/` 400·500·600·700, 굵기마다 `unicode-range` 청크 94개. SIL OFL 1.1, `LICENSE.txt` 동봉 | `globals.css` 가 `./font-faces.css` 를 import. `scripts/sync-fonts.mjs` 가 `@ibm/plex-sans-kr` 에서 두 라우트 그룹에 같은 파일을 생성한다. `display: swap` |

- 대시보드와 같은 글꼴 · 같은 파일이다. 화면에 나온 글자가 든 청크만 받는다.
- 로딩 중 대체 서체 `IBM Plex Sans KR Fallback` 은 Arial(라틴)과 Apple SD Gothic Neo(한글)를 `size-adjust` 로 Plex 크기에 맞춘 것이라 교체 때 줄이 덜 밀린다.
- 매그넘이 쓰는 Neue Haas Grotesk는 유료라 쓰지 않는다.
- 기울임꼴(italic)은 공개 사이트에서 쓰지 않아 넣지 않았다. 리치 텍스트의 `<em>`은 브라우저가 기울여 그린다.

### 굵기 규칙 — 제목 500, 본문 400

| 대상                              | 굵기      | 근거                                                              |
| --------------------------------- | --------- | ----------------------------------------------------------------- |
| 모든 제목 (h1~h3, 카드 제목 포함) | **500**   | 매그넘의 제목 굵기. 한글이 뭉치지 않으면서 본문과 확실히 구분된다 |
| 본문 · 설명 · 메타                | **400**   |                                                                   |
| 라벨 · 버튼 · eyebrow · 내비      | **500**   | 대문자 라틴 라벨은 500이면 충분히 읽힌다                          |
| 600 / 700                         | 쓰지 않음 | 헤더 로고 글자(이미지 대체 텍스트 성격)만 예외                    |

### 스케일 — 네 단계

글자 크기는 **네 단계뿐이다**. 화면마다 조금씩 다른 크기를 쓰지 않고, 무엇이든 아래 넷 중 하나에 넣는다. 행간 · 자간도 단계마다 하나다.

| 단계           | 토큰                      | 크기 (모바일 → md) | 굵기 | 행간 | 자간    | 쓰는 곳                                                                                                                                       | 코드                                          |
| -------------- | ------------------------- | ------------------ | ---- | ---- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| ① 제목         | `{typography.title}`      | 36px → 48px        | 500  | 1.15 | −0.01em | 페이지 h1(`PageTitleHero` · 상세 · 사진가 · 졸업스냅 · 오류), 홈 h1 "연영회", 홈 전면 사진 히어로 제목(`<p>`)                                 | `pageTitleClass` · `titleTypeClass`           |
| ② 소제목       | `{typography.subheading}` | 24px → 28px        | 500  | 1.3  | −0.01em | 섹션 제목(`SectionShell` · `EditorialSection`), 사진·글 행 제목, 사진 카드 제목, 블록 제목(h3), 상세 본문 안 소제목, 홈 포스터 히어로 옆 제목 | `sectionHeadingClass` · `subheadingTypeClass` |
| ③ 본문         | `{typography.body}`       | 16px               | 400  | 1.75 | 0       | 본문 · 설명 · 요약 · 목록 값 · 리치 텍스트 본문                                                                                               | `text-base`                                   |
| ④ 작은 글씨    | `{typography.small}`      | 14px               | 400  | 1.5  | 0       | 날짜 · 장소 · 메타 · 캡션 · 한글 라벨(은행 · 신청 기간 …) · 푸터 · 저작권                                                                     | `text-sm`                                     |
| ④ 변형 label   | `{typography.label}`      | 14px               | 500  | 1.5  | +0.04em | 버튼 · 내비 · 배지 (라틴은 대문자)                                                                                                            | `text-sm font-medium …`                       |
| ④ 변형 eyebrow | `{typography.eyebrow}`    | 14px               | 500  | 1.5  | +0.08em | eyebrow · 푸터 라벨 (대문자)                                                                                                                  | `eyebrowClass`                                |

- ①·②는 `_components/public-ui.ts`의 클래스 상수로만 쓴다. 색이 없는 `titleTypeClass` · `subheadingTypeClass`(사진 위 흰 글자 등)와 잉크 색을 붙인 `pageTitleClass` · `sectionHeadingClass`가 있다.
- ③·④는 Tailwind 기본 `text-base` · `text-sm`이다. 행간(1.75 · 1.5)은 `globals.css`의 `@theme`이 정하므로 호출부에서 `leading-[…]`를 붙이지 않는다.
- 리치 텍스트(활동 · 전시 상세 본문, 모집 공고, 졸업스냅 안내)는 `public-rich-text` 클래스를 붙인다. `RichTextContent`의 대시보드용 기본 크기를 본문 ③ · 본문 안 h2/h3 ② · 코드 ④로 바꾼다.
- `text-xs` · `text-lg` · `text-xl` 이상과 그 밖의 임의 크기(`text-[…rem]`)는 쓰지 않는다. `md:`로 한 단계 키우는 것도 ①·② 상수 안의 것뿐이다.
- 예외 둘: 헤더 · 푸터 로고 옆 글자(`text-[0.8rem]` 두 줄 = 로고 높이 1.92rem, 로고 그림의 일부)와 사진가 모달의 사진 없는 자리 머리글자(`text-[3rem]`, 글이 아니라 장식).

### 자간 · 줄바꿈

- **제목만 살짝 좁힌다**: −0.01em. 예전 −0.02em은 한글 획이 붙어 보여 줄였다. 한글에 그 이상 음수 자간을 주지 않는다.
- **대문자 라벨은 벌린다**: 버튼·내비 +0.04em, eyebrow +0.08em.
- **본문은 건드리지 않는다.**
- **줄은 어절 단위로 바꾼다**: `body`에 `word-break: keep-all` + `overflow-wrap: break-word`. 공백 없는 긴 링크 이름과 사용자가 입력한 제목(카드 · 행 제목, 링크트리 그룹 이름)은 해당 요소에서 `wrap-anywhere`로 따로 푼다 — `break-word`는 최소 폭 계산에 들어가지 않아 격자 칸과 `items-start` 열이 가장 긴 어절만큼 넓어진다. 어절 사이에서는 그대로 `keep-all`로 끊긴다.
- 숫자가 세로로 맞아야 하는 곳(계좌번호, 기수 연도, 사진가 기수)은 `tabular-nums`. 고정폭 글꼴(`font-mono`)은 쓰지 않는다.

### 대문자 사용 규칙

`uppercase`는 **라틴 라벨에만** 적용한다 — eyebrow(`Latest Activities`, `Bank Transfer`), 버튼, 내비. 한글 제목·본문·사용자 데이터(전시명·활동명)에는 쓰지 않는다. 한글 라벨(은행·계좌번호 등)은 eyebrow 대신 `text-sm text-(--text-muted)`로 쓴다.

## Layout

### 컨테이너 — `public-container` 하나

`globals.css`의 `@utility public-container`. 매그넘의 page-width(최대 1396px, 좌우 25 → 50px)를 Tailwind 브레이크포인트로 옮긴 것이다. 헤더·푸터·모든 페이지가 이것 하나를 쓴다.

| 화면 폭       | 좌우 여백 | 콘텐츠 폭 (sizes 계산 기준) |
| ------------- | --------- | --------------------------- |
| < 768px       | 20px      | `100vw - 40px`              |
| 768 ~ 1279px  | 40px      | `100vw - 80px`              |
| 1280 ~ 1439px | 64px      | `100vw - 128px`             |
| ≥ 1440px      | 64px      | **1312px** 고정             |

글이 주인공인 블록 안에서는 읽기 폭을 따로 좁힌다 — 본문 `max-w-3xl`(768px), 행의 글 칸 `max-w-[34rem]`.

### 섹션 리듬

```
SectionShell (가운데 머리)  : py-16 md:py-24        (64px → 96px), 머리 아래 mb-12 md:mb-16
EditorialSection (왼쪽 머리): py-10 md:py-14        (40px → 56px), lg 이상 4/8 칸 grid gap-10
PageTitleHero               : pt-12 pb-14 md:pt-20 md:pb-20
사진·글 행 사이             : space-y-16 md:space-y-28 (전시 목록은 20 → 32)
사진 격자                   : gap-x-10, gap-y-14 md:gap-y-16
```

섹션 사이에 선을 긋지 않는다. 다음 섹션은 여백과 eyebrow로 시작한다.

### 사진 배치 패턴

| 패턴                 | 구성                                                                                       | 쓰는 곳                                                        |
| -------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| **전면 사진 히어로** | 헤더 아래 화면의 86%를 덮는 사진 + 아래쪽 그라디언트 위 eyebrow·제목·메타·링크             | 홈 첫 화면(가로 사진). 세로 포스터는 포스터 띠(`hero-feature`) |
| **사진 · 글 행**     | 사진 58%(3:2) 또는 포스터 38→34%(2:3) + 글. 행마다 좌우를 바꾼다. 모바일은 사진 위·글 아래 | 홈 최근 활동 앞 2건, 활동 기록 첫 건, 전시 목록                |
| **캡션 격자**        | 테두리 없는 3:2 사진 + 아래 메타 · 제목 · 요약                                             | 홈 최근 활동 3건째부터(2열), 활동 기록(3열)                    |
| **원본 비율 갤러리** | justified rows, 크롭 없음, 테두리 없음                                                     | 활동·전시 상세                                                 |
| **가는 선 목록**     | 머리선 · 행 구분선 모두 1px `surface-border`                                               | 연간 활동 · 연혁 · 계좌 · 사용처 · 첨부 · 링크트리 · 퀵링크    |

### 브레이크포인트

| 이름 | 폭     | 주요 변화                                                       |
| ---- | ------ | --------------------------------------------------------------- |
| 기본 | ~639px | 1열. 헤더 72px + 햄버거. 사진·글 행은 위아래로                  |
| `sm` | 640px  | 캡션 격자 2열                                                   |
| `md` | 768px  | **데스크톱 내비 전환점.** 헤더 80px, 여백 40px, 사진·글 행 가로 |
| `lg` | 1024px | 캡션 격자 3열(활동 기록), EditorialSection 4/8 칸               |
| `xl` | 1280px | 컨테이너 여백 64px, 행 간격 64px                                |

모두 모바일 우선(min-width) 질의다. 예전 `max-[1024px]` 류 질의는 걷어 냈다.

### 헤더 오프셋

헤더가 `position: fixed`이므로 본문은 `PublicHeaderSafeArea`로 감싼다. 높이는 변수로만 참조한다(`--public-header-height-mobile` 72px / `-desktop` 80px). 전면 사진 높이도 `calc(100svh - var(--public-header-height-desktop))` 처럼 이 변수에서 계산한다.

## Elevation & Depth

깊이는 거의 쓰지 않는다. 화면은 평평하고, 위계는 크기와 여백이 만든다.

| 레벨                | 처리                                           | 사용처                                        |
| ------------------- | ---------------------------------------------- | --------------------------------------------- |
| **0 — 평면 (기본)** | 그림자 · 테두리 없음                           | 사진 · 카드 · 섹션 · 버튼 전부                |
| **1 — 부착**        | `shadow-[0_2px_10px_var(--shadow-strong)]`     | 스크롤된 헤더 (`scrollY > 50`)                |
| **2 — 떠 있음**     | `shadow-[0_4px_15px_var(--shadow-strong)]`     | 내비 드롭다운 · 사진가 정보 모달              |
| **3 — 오버레이**    | `bg-black/90` 전면 + 컨트롤 `backdrop-blur-sm` | 라이트박스 · 모달 백드롭 · 모바일 메뉴 백드롭 |

그림자 색은 반드시 `var(--shadow-strong)`. 카드에 그림자를 주지 않고, hover에서 그림자를 키우지 않는다.

## Shapes

### 반경 — 값이 두 개뿐인 시스템

| 토큰             | 값      | 허용 대상                                           |
| ---------------- | ------- | --------------------------------------------------- |
| `{rounded.none}` | **0px** | 사진, 버튼, 패널, 모달, 입력, 드롭다운 — **기본값** |
| `{rounded.full}` | 9999px  | 아바타, 아이콘 버튼(테마 토글, 라이트박스), 상태 칩 |

`rounded-sm/md/lg/xl/2xl/[5px]`는 이 시스템 밖이다. **원형이어야 할 것만 원형, 나머지는 전부 각짐.**

### 선 두께

| 두께 | 용도                                                    |
| ---- | ------------------------------------------------------- |
| 1px  | 목록 머리선 · 행 구분선 · 푸터 내부 구분선              |
| 2px  | 보조 버튼 테두리, 내비 밑줄, 드롭다운 상단선, 햄버거 바 |

왼쪽 강조 바(`border-l-4`)와 제목 밑 2px 선(`border-b-2`)은 걷어 냈다.

### 이미지 프레임

| 비율      | 용도                                                           |
| --------- | -------------------------------------------------------------- |
| **3 / 2** | 활동 사진(행·캡션 격자) — **기본 비율**. 35mm 필름과 같은 비율 |
| **2 / 3** | 전시 포스터                                                    |
| 화면 비율 | 홈 전면 사진 (`object-cover`)                                  |
| **1 / 1** | 아바타 · 사진가 모달 사진                                      |
| 원본 비율 | 사진 갤러리 (justified rows — 크롭 없음)                       |

### 사진 위 글자

사진 위에 글자를 얹는 곳은 **홈 전면 사진 하나뿐**이다. 글 뒤에는 아래 75%에서 글 위 55%까지 검정을 깔고, 그 위 8rem 에서 투명으로 흐리게 한 그라디언트 한 장을 둔다. 사진이 아무리 밝아도 흰 글자가 4.5:1 이상이다(흰 바탕에서 작은 eyebrow 4.7:1). 목록의 사진에는 글자를 얹지 않는다 — 캡션은 사진 **아래**에 두어 hover 없는 기기에서도 항상 보인다.

## Components

반복되는 클래스 묶음은 `app/(home)/_components/public-ui.ts`에 있다 — `eyebrowClass`, `buttonPrimaryClass`, `buttonOutlineClass`, `groupButtonLabelClass`, `textLinkClass`, `sectionHeadingClass`, `backLinkClass`. 같은 문자열을 파일마다 다시 쓰지 말고 이것을 import 한다.

### `site-header` — 고정 헤더

- `fixed inset-x-0 top-0`, 높이 72px → `md:80px`, 바탕 `{colors.surface-elevated}`, 안쪽은 `public-container`
- 스크롤 50px 초과 시 하단 헤어라인 + 레벨 1 그림자
- 왼쪽 로고, 오른쪽 내비 + 테마 토글. `md` 미만은 햄버거

### `nav-link` / `nav-dropdown`

- `{typography.label}` — 14px · 500 · 대문자 · +0.04em
- 활성·hover는 2px 밑줄이 자라는 것으로만 표시한다(색을 바꾸지 않는다)
- 하위 메뉴 항목은 14px 400, hover 바탕 `{colors.surface-muted}`

### `button-primary` · `button-outline`

| 클래스               | 모양                                                                                       | 쓰는 곳                    |
| -------------------- | ------------------------------------------------------------------------------------------ | -------------------------- |
| `buttonPrimaryClass` | `{colors.accent}` 채움 + `accent-foreground` 글자, hover 시 opacity 0.8                    | 한 화면에 하나뿐인 주 행동 |
| `buttonOutlineClass` | 투명 + 2px `text-primary` 테두리, hover 시 반전(`bg-(--text-primary) text-(--bg-primary)`) | 그 밖의 버튼               |

- 공통: 높이 48px → `md:52px`, 좌우 28px → `md:40px`, 14px · 500 · 대문자 · +0.04em, 반경 0
- 카드 전체가 링크일 때 안의 "버튼처럼 보이는 표시"는 `groupButtonLabelClass` — 실제 링크는 바깥 `group`이고, 반전도 `group-hover`로 따라간다
- 글 속 링크는 `textLinkClass`(밑줄 + 44px 터치 높이), 상세 페이지 위 "돌아가기"는 `backLinkClass`(`← ` + 흐린 글자)

### `eyebrow`

`eyebrowClass` — ④ 14px · 500 · 대문자 · +0.08em · `{colors.text-muted}`. 블록 머리에 라틴 한두 단어로 쓴다(`Latest Activities`, `Archive`, `Bank Transfer`). 문장을 넣지 않는다.

### `section-shell` — 가운데 머리 섹션

`SectionShell` — eyebrow · `{typography.subheading}` 제목 · 짧은 설명을 가운데 정렬로 쌓고 그 아래에 내용을 둔다. 섹션 사이 선 없음. 홈의 "최근 활동 기록", "자주 찾는 링크"가 이것이다.

### `page-title-hero` — 하위 페이지 머리

`PageTitleHero({ eyebrow?, title, description? })` — 가운데 정렬, `{typography.title}` 제목 · `{typography.body}` 설명, 아래 구분선 없음. 페이지의 `public-container` 안에 둔다.

### `editorial-section` — 왼쪽 머리 섹션

`EditorialSection({ eyebrow?, title, headingId?, children })` — `lg` 이상에서 왼쪽 4칸에 eyebrow·제목, 오른쪽 8칸에 본문. 제목은 `{typography.subheading}`(`sectionHeadingClass`). 그 아래 폭에서는 위아래로 쌓는다. 소개·모집·후원처럼 **글이 주인공인 페이지**의 기본 단위다.

### `hero-feature` — 홈 히어로

`HeroShowcase` 안의 `HeroFeatureView`. 레이아웃은 아래 모양만 안다(`features/public/model/home-hero-feature.ts`).

```ts
type HeroFeature = {
  href;
  imageUrl; // null 이면 사진 자리에 "포스터 준비 중"
  imageAlt;
  eyebrow;
  title;
  meta;
  layout: "cover" | "poster";
  aspectRatio; // poster 프레임 비율(가로/세로). 모르면 null → 2:3
  testIds: { link; image; meta };
};
```

대시보드 사이트 설정의 "홈 첫 화면"에서 고른 대상을 `toHeroFeatures()`가 이 모양(장 목록)으로 바꾼다. 기본은 진행 중이거나 다가오는 전시 중 가장 이른 것, 없으면 가장 최근에 끝난 전시다. 특정 전시(여러 개, 최대 10개, 순서대로) · 활동 · 졸업스냅을 고를 수도 있다. 다른 대상을 올리려면 이 모양으로 바꾸는 함수 하나만 추가한다. 보여 줄 전시가 하나도 없으면 전면 사진과 같은 높이의 빈 면에 "준비 중"을 둔다(링크 아님).

| 대상     | `layout`                                                                     | eyebrow           | `testIds` (link · image · meta)                                                                    |
| -------- | ---------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| 전시     | `poster`                                                                     | `Exhibition`      | `home-hero-exhibition-card-<id>` · `home-hero-exhibition-image` · `home-hero-exhibition-meta`      |
| 활동     | `cover`                                                                      | `Activity`        | `home-hero-activity-feature-<id>` · `home-hero-activity-image` · `home-hero-activity-meta`         |
| 졸업스냅 | 저장된 사진이 가로로 넓으면 `cover`, 그 밖(세로·정사각·크기 모름)은 `poster` | `Graduation Snap` | `home-hero-graduation-snap` · `home-hero-graduation-snap-image` · `home-hero-graduation-snap-meta` |

링크에는 `data-hero-layout="cover"` 또는 `"poster"`가 붙는다.

- **`cover` — 전면 사진**: 가로 사진이 헤더 아래 화면 높이의 86%를 덮는다(첫 화면 아래 흰 바탕이 살짝 보이게)(`object-cover`, `sizes="100vw"`). 패럴랙스로 최대 110px 내려가므로 프레임 위로 110px 더 잡는다. 글은 아래쪽 그라디언트 한 장(위 "사진 위 글자") 위에 흰색 eyebrow · 제목 · 메타 · "자세히 보기".
- **`poster` — 포스터 띠**: 포스터를 자르지 않고(`object-contain`) `bg-secondary` 띠 위 글 옆에 둔다. 띠는 헤더 아래 화면 높이의 86%(최소 높이라 글이 길면 늘어난다)이고 포스터가 띠의 대부분(띠 - 4rem, 최대 56rem)을 채운다. 틀 비율은 포스터 실제 비율(전시는 서버에서 읽은 크기, 모르면 2:3)이다. md 이상 가로 화면에서만 포스터와 글을 나란히 두고 글 칸은 최소 18rem, 그 밖(모바일·세로 태블릿)은 포스터 위 · 글 아래로 쌓는다. 옆 글은 작게(제목 ②) 잉크 색.
- 제목은 `<p>`다 — `cover`는 `{typography.title}`, `poster`는 포스터가 띠를 채우도록 한 단계 작은 `{typography.subheading}`. 히어로가 페이지 h1("연영회")보다 앞에 나오므로 제목 요소로 두지 않는다.
- 사진은 두 모양 모두 `priority` + `fetchPriority="high"`(LCP).
- **여러 전시 — `HeroCarousel`**: 고른 전시 중 공개로 불러온 것이 둘 이상이면 7초마다 다음 장으로 넘긴다(마지막 다음은 처음). 하나면 위와 같이 정적, 하나도 없으면 최근 전시. 모든 장을 서버가 그려 한 칸에 겹쳐 두므로 띠 높이는 가장 긴 장에 맞고 넘겨도 바뀌지 않는다. 첫 장만 `priority`, 나머지는 `loading="lazy"`로 페이지 load 뒤 다음 장 하나씩 미리 받는다. 띠 아래에는 몇 번째 장인지 보여 주는 점(44px 버튼, 지금 장은 채운 원 + `aria-current`)만 둔다 — 진행 막대 · 멈춤 버튼은 두지 않는다(클라이언트 요청). 7초는 보이지 않는 타이머 요소의 CSS 애니메이션이 잰다. 점을 한 번 누르면 그 뒤로는 저절로 넘기지 않는다(멈춤 버튼 대신 터치 · 화면 낭독기 사용자도 멈출 수 있게, WCAG 2.2.2). 그 밖에 마우스 hover, 키보드 포커스(`:focus-visible`만), 탭 숨김이면 멈췄다가 다시 움직이면 남은 시간부터 이어 간다. 감소 모드에서는 타이머가 숨겨져 저절로 넘기지 않고 점으로만 넘긴다. 회전 영역은 `aria-roledescription="carousel"` + `aria-label="홈 첫 화면"`, 점은 `aria-label="n번째 장 보기: 제목"`, 장은 `"slide"` + `aria-label="n / 총"`, 장 목록은 회전 중 `aria-live="off"`, 멈춘 동안 `"polite"`.
- 키보드 포커스: 링크를 덮는 사진이 링크의 box-shadow 를 가리므로 링크 맨 위의 빈 요소에 두 색 띠를 그린다(안쪽 6px 검정 70%, 가장자리에서 2~4px 흰 선). 밝은 사진 · 어두운 사진 · 포스터 띠(라이트/다크) 어디서든 보인다.
- 사진 아래 소개 블록: eyebrow · h1 "연영회" + "연세대학교 사진 동아리" · 소개문 · CTA 3개 · `Since 1966` / `Recent Activity` 한 줄

### `image-with-text-row` — 사진 · 글 행

`ImageWithTextRow` (`_components/editorial-media.tsx`). 사진과 글 전체가 하나의 링크다.

- `orientation="landscape"`: 사진 58%, 3:2 — `ROW_LANDSCAPE_SIZES`
- `orientation="portrait"`: 포스터 38% → `lg` 34%, 2:3 — `ROW_PORTRAIT_SIZES`
- `reverse`로 행마다 좌우를 바꾼다. 글 칸: 부제(`{typography.small}` muted) → `{typography.subheading}` → 메타 → 요약(4줄까지) → `groupButtonLabelClass` 표시
- hover: 사진만 프레임 안에서 1.03배(감소 모드에서는 고정)

### `photo-caption-card` — 캡션 격자 카드

`PhotoCaptionCard`. 테두리 없는 3:2 사진, 그 아래 메타(날짜 · 조회수, `{typography.small}`) → `{typography.subheading}`(hover 시 밑줄. 활동 기록 목록 격자는 `compactTitle` 로 `{typography.body}` 500) → 요약 2줄(`{typography.body}`).

### `hairline-list` — 가는 선 목록

상자 대신 쓰는 목록 형식. 머리에 `border-t border-(--surface-border)`, 행마다 `border-b border-(--surface-border)` + 위아래 16~20px — 머리선도 행 구분선과 같은 연한 1px 헤어라인이다(진한 머리선을 쓰지 않는다). 연간 활동 · 연혁 · 계좌 정보 · 후원금 사용 내역 · 첨부 자료(`AttachmentList`) · 링크트리 · 퀵링크가 모두 이 형식이다.

### `badge-status` — 상태 칩

`rounded-full border px-2.5 py-0.5 text-sm font-medium` (④ label). 색은 위 "상태 표시 — 무채색으로만" 표를 따른다.

### `attachment-row` — 첨부 행

`AttachmentList`. 가는 선 목록의 행 — 아이콘 · 제목(500, hover 밑줄) · 파일명과 크기 또는 URL · 오른쪽 대문자 동작 라벨(`다운로드` / `링크 열기`). 파일은 `<a download>`, 링크는 새 탭.

### `photo-gallery-item` — 상세 갤러리 타일

테두리 없이 `bg-(--surface-muted)` 자리만 깐다. 레이아웃 수학은 전부 `globals.css`의 `.photo-gallery`에 있고 `--photo-aspect`(순수 숫자)로 제어한다.

### `photo-lightbox` — 확대 보기

변경 없음. `fixed inset-0 bg-black/90`, portal 필수, 원형 컨트롤 44px, Esc · ← · →, 닫을 때 포커스 복귀.

### `member-modal` — 사진가 정보

모서리 0, 레벨 2 그림자, 사진은 각진 정사각형, 닫기 버튼은 2px 테두리 버튼. 정보는 가는 선 목록. (예전의 둥근 모서리 · 큰 그림자 · 뒤쪽 빛 번짐은 걷어 냈다.)

### `site-footer` — 푸터

라이트/다크 무관하게 항상 어두운 밴드(`{colors.footer-bg}`). 라벨은 eyebrow(④ 14px · 500 · 대문자), 내용 · 저작권 줄 ④ 14px. 안쪽은 `public-container`. 매그넘은 밝은 회색 푸터지만, 어두운 밴드가 페이지 끝을 분명히 해 주어 유지했다.

## Do's and Don'ts

### Do

- 색은 **CSS 변수로만** 참조한다 — `text-(--text-primary)`, `bg-(--surface-muted)`.
- 폭은 **`public-container`** 하나로 잡는다.
- 덩어리는 **여백**으로 나눈다. 목록이 필요하면 가는 선 목록을 쓴다.
- 제목은 **500**, 본문은 **400**. 제목 자간은 −0.01em까지만.
- 글자 크기는 **네 단계**(① 제목 · ② 소제목 · ③ 본문 `text-base` · ④ 작은 글씨 `text-sm`) 중 하나로 고른다. ①·②는 `public-ui.ts` 상수로.
- 블록은 **대문자 라틴 eyebrow → 한글 제목** 순서로 쌓는다.
- 버튼은 `public-ui.ts`의 클래스를 쓴다. 주 버튼은 한 화면에 하나.
- 사진 캡션은 사진 **아래**에 둔다.
- `next/image`의 `sizes`는 실제 표시 폭으로 계산해 적고, 계산 근거를 주석으로 남긴다(아래 Imagery).
- 모든 애니메이션은 `prefers-reduced-motion`으로 게이트한다.
- 버튼류 요소에 kebab-case `data-testid`를 붙인다(계약 테스트가 강제).
- 터치 타깃은 최소 44px(`min-h-11`).

### Don't

- **카드에 1px 테두리 상자를 두르지 않는다.** 그림자도 주지 않는다.
- **둥근 모서리를 만들지 않는다.** 원형이어야 할 것만 `rounded-full`.
- **왼쪽 강조 바(`border-l-4`), 상자 속 상자, 가운데 정렬 안내 상자를 만들지 않는다.** 예전 후원 페이지가 "AI가 만든 것 같다"는 말을 들은 이유다.
- **`font-semibold` / `font-bold`를 제목에 쓰지 않는다.**
- **네 단계 밖의 글자 크기를 만들지 않는다** — `text-xs` · `text-lg` · `text-xl`… · `text-[…rem]` · `md:text-lg` 같은 화면별 키우기 금지(예외는 Typography 스케일 아래 목록뿐).
- **목록 머리선을 진하게 긋지 않는다.** 목록의 선은 모두 1px `surface-border`.
- **`font-mono`로 숫자를 쓰지 않는다.** 정렬이 필요하면 `tabular-nums`.
- **한글에 음수 자간을 크게 주지 않는다**(−0.01em 초과 금지).
- **hex · Tailwind 원시 팔레트(`blue-500`, `emerald-50` …)를 쓰지 않는다.**
- **`text-white`를 토큰 대신 쓰지 않는다.** 예외는 항상 어두운 사진 그라디언트 위 글자뿐이다.
- **사진 위에 글자를 얹지 않는다**(홈 전면 사진 예외). hover에서만 보이는 정보도 만들지 않는다.
- **`(dashboard)` 토큰과 클래스(`text-title`, `bg-canvas`, `shadow-soft` …)를 가져오지 않는다.** `route-group-isolation` 테스트가 막는다.

---

> 아래 섹션들은 DESIGN.md 표준 스펙에 없는 **프로젝트 확장**이다.

## Motion (확장)

모션은 **콘텐츠의 등장을 돕는 역할**만 한다. 주의를 끌기 위한 모션은 없다.

### 표준 값

| 상황                   | 값                                                                                                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 스크롤 등장 (`Reveal`) | `opacity 0→1`, `y 18→0`, `duration 0.6`, `ease [0.22, 1, 0.36, 1]`, 한 번만                                                                                                                                 |
| 목록 스태거            | `delay = index * 0.04`                                                                                                                                                                                      |
| CSS 전환 (색상)        | `transition-colors duration-200`                                                                                                                                                                            |
| 사진 hover             | 프레임 안에서 `scale-[1.03]`, `duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]`                                                                                                                             |
| 히어로 패럴랙스        | **사진만** `y 0→110px` (스크롤 진행률 연동). 글자는 움직이지 않는다                                                                                                                                         |
| 히어로 장 넘김         | 커튼 와이프: 새 장 `clip-path inset(100%→0)` + 포스터 `scale 1.06→1` 1.1s, 글 줄 `y 1.25rem→0` · `opacity 0→1` 0.7s(줄마다 +60ms), `ease [0.22, 1, 0.36, 1]`. 감소 모드는 0.4s 크로스페이드, 자동 넘김 없음 |
| 라이트박스 페이드      | `duration 0.2`, `ease [0.22, 1, 0.36, 1]`                                                                                                                                                                   |

### 규칙

1. **감소 모드 게이트는 의무다.** 등장 · 패럴랙스 · 사진 확대는 감소 모드에서 멈추고(`motion-reduce:` 또는 `@media (prefers-reduced-motion)`), 콘텐츠가 처음부터 최종 위치에 보인다. 스켈레톤의 `animate-pulse`도 `motion-reduce:animate-none`.
2. **LCP 자리에는 등장 애니메이션을 걸지 않는다.** 홈 전면 사진, 활동 기록 첫 행, 전시 목록 첫 행은 처음부터 보인다.
3. 카드를 들어 올리는 hover(위로 이동 · 그림자)는 쓰지 않는다. hover는 사진 확대 · 제목 밑줄 · 버튼 반전 세 가지다.
4. **공개 라우트에서 motion/framer-motion 을 쓰지 않는다.** 위 값들은 `globals.css`의 CSS 전환과 아일랜드(`RevealObserver`, `HeroParallax`, 여러 전시일 때 `HeroCarousel`)로 구현돼 있다 — `docs/performance-architecture.md` 참고.

## Accessibility (확장)

- **포커스 링**: `focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)`.
  `overflow-hidden` 컨테이너 안에서는 링이 잘리므로 `focus-visible:-outline-offset-2`로 안쪽에 그린다(갤러리 타일 참고).
  어두운 오버레이 위에서는 `outline-white`.
- **터치 타깃 44px**: `min-h-11`(로고·푸터 링크), `h-11 w-11`(햄버거·라이트박스 컨트롤).
- **이미지 `alt`**: 장식 이미지는 `alt=""` + `aria-hidden`, 콘텐츠 이미지는 제목을 그대로.
- **링크 `aria-label`**: 카드 전체가 링크면 `aria-label="{제목} 상세 보기"`.
- **토글 상태**: `aria-pressed`(테마), `aria-expanded`(모바일 메뉴).
- **모달**: `role="dialog"` + `aria-modal="true"` + 포커스 이동/복귀 + 배경 스크롤 잠금 + Esc.
- **라이브 영역**: 라이트박스 카운터는 `aria-live="polite"`.
- **색만으로 정보를 전달하지 않는다** — 내비 활성 상태도 색이 아닌 밑줄로 표시한다.

## Imagery (확장)

- **`AppImage`(`features/media/client/app-image.tsx`)를 `next/image` 자리에 쓴다.** 예외는 모집 홍보 이미지(`resolveCdnImageAttributes` + `<img>`, 원본 비율 유지)뿐이다.
- vinext 는 `images.loaderFile` 을 무시하므로 `AppImage` 가 `features/media/model/cloudflare-image-loader.ts` 의 규칙으로 R2 URL을 Cloudflare Image Transformations 로 보낸다(srcSet 포함). `/_next/image` 엔드포인트는 쓰지 않는다.
- `(home)`의 모든 `<Image>`는 `data-image-skeleton` 프레임 안에 두고 `suppressHydrationWarning`을 붙인다(`public-image-skeleton-contract` 테스트).
- **`sizes` 필수.** 기준 폭은 `public-container`의 콘텐츠 폭(위 Layout 표)이고, ≥1440px 에서는 vw 대신 실제 px 를 적는다.

| 자리                      | `sizes`                                                                                            | 계산                               |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 홈 전면 사진              | `100vw`                                                                                            | 화면 폭 전체                       |
| 홈 포스터 히어로          | `heroPosterSizes(aspect)` (hero-showcase.tsx)                                                      | 띠 규칙에서 비율별로 계산          |
| 사진 · 글 행 (가로)       | `(min-width: 1440px) 761px, (min-width: 768px) 56vw, calc(100vw - 40px)`                           | 1312 × 0.58                        |
| 사진 · 글 행 (포스터)     | `(min-width: 1440px) 446px, (min-width: 1024px) 34vw, (min-width: 768px) 38vw, calc(100vw - 40px)` | 1312 × 0.34                        |
| 홈 캡션 격자 (2열)        | `(min-width: 1440px) 636px, (min-width: 640px) 46vw, calc(100vw - 40px)`                           | (1312 − 40) / 2                    |
| 활동 기록 캡션 격자 (3열) | `(min-width: 1440px) 411px, (min-width: 1024px) 30vw, (min-width: 640px) 46vw, calc(100vw - 40px)` | (1312 − 80) / 3                    |
| 상세 갤러리 타일          | `(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1440px) 38vw, 548px`              | 1312 / 3 × 1.25 (커지는 타일 여유) |
| 모집 홍보 이미지          | `(min-width: 1440px) 419px, (min-width: 1024px) 30vw, (min-width: 640px) 50vw, 100vw`              | 12칸 중 8칸(861px)을 2열로         |

- **`priority` / `fetchPriority="high"`는 페이지의 LCP 사진 한 장에만.** 홈 히어로 사진(전면 · 포스터), 활동 기록 첫 사진, 전시 목록 첫 포스터, 상세 갤러리 첫 장.
- 변환 대상이 아닌 자산(로컬 `/public`, 구글 프로필)은 `shouldUseUnoptimizedImage()`로 판정해 `unoptimized`를 넘긴다.
- `images.deviceSizes` / `imageSizes`는 Cloudflare 무료 한도(월 5,000 변환)를 위해 줄여 둔 값이다. 늘리지 말 것.

## 개편 기록 (확장)

### 2026-12 매그넘 갤러리 기준 개편에서 걷어 낸 것

| 걷어 낸 것                                                  | 있던 곳                                                                     | 대신                                          |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------- |
| 카드의 1px 테두리 상자                                      | 홈 활동 · 퀵링크, 소개 3카드, 모집 섹션, 오류 페이지, 링크트리, 갤러리 타일 | 여백 · 가는 선 목록                           |
| 둥근 모서리 `rounded-lg/xl/2xl/[5px]`                       | 후원, 첨부 목록, 사진가 모달                                                | 반경 0                                        |
| 카드 그림자 (`shadow-[0_2px_4px…]`, 하드코딩 rgba 포함)     | 후원 카드, 링크트리 카드, 전시 포스터                                       | 없음                                          |
| 왼쪽 강조 바 `border-l-4`, 상자 속 상자                     | 후원 "사용 내역"                                                            | 가는 선 목록                                  |
| 고정폭 글꼴 `font-mono` 계좌 정보, "계좌번호: …" 한 줄      | 후원                                                                        | 라벨/값 분리, 큰 `tabular-nums`, `select-all` |
| 가운데 정렬 둥근 안내 상자                                  | 후원 맺음말                                                                 | 본문 칸에 맞춘 짧은 글                        |
| 같은 제목 반복("후원 안내" h1 + h2)과 일반론 문단           | 후원                                                                        | 계좌 → 사용 내역 → 회계 자료 → 맺음말         |
| 원시 팔레트 상태 칩 (blue/emerald/slate/rose)               | 모집 상태, 사진가 협업 여부                                                 | 무채색 칩                                     |
| 모달 뒤 빛 번짐(radial-gradient blur) · ring · 큰 그림자    | 사진가 모달                                                                 | 레벨 2 그림자 하나                            |
| 사진 위 hover 오버레이 정보                                 | 활동 기록 타일, 전시 포스터                                                 | 사진 아래 캡션                                |
| 히어로 타일 hover 리프트(`.hero-lift*`), 글자 패럴랙스      | 홈 히어로                                                                   | 사진만 패럴랙스                               |
| 제목 `font-semibold` / `font-bold`, 자간 −0.02em            | 하위 페이지 제목 전반                                                       | 500, −0.01em                                  |
| `max-w-[1200px]` / `max-w-300` 혼용, `max-[1024px]` 류 질의 | 전 페이지                                                                   | `public-container`, 모바일 우선 질의          |
| 공개 그룹에 Pretendard `@font-face` 없음                    | `layout.tsx`                                                                | `font-faces.css` import (IBM Plex Sans KR)    |

### 남은 차이

| 위치                  | 현재                                        | 기준                                | 영향                                       |
| --------------------- | ------------------------------------------- | ----------------------------------- | ------------------------------------------ |
| `globals.css` `.dark` | `--surface-strong-border: #465162` (2.39:1) | 3:1 이상                            | 낮음 — 새 컴포넌트는 이 토큰을 쓰지 않는다 |
| 헤더 · 푸터 로고 글자 | `font-bold tracking-[-0.02em]`              | 로고 이미지와 한 덩어리라 예외로 둠 | 없음                                       |
| 테마 토글             | `rounded-full` 분할 버튼                    | 원형 아이콘 버튼 규칙 안            | 없음                                       |
| 글꼴                  | IBM Plex Sans KR (무료)                     | 매그넘은 Neue Haas Grotesk (유료)   | 고객 확인 후 구매 시 글꼴 파일과 스택 교체 |
