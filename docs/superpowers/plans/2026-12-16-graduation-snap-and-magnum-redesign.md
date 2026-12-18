# 졸업스냅 페이지 + 홈 히어로 선택 + 매그넘풍 디자인 — 구현 계획

작성일: 2026-12-16 · 상태: 계획만 작성, 구현 전 · 작업 브랜치: `dev`

## 입력 자료 (저장소 루트, 추적 안 함)

- `yonyoung-site.zip` — 졸업스냅 시안. `about/graduation-snap/index.html`, `portfolio/index.html`,
  `graduation-snap.css`(`gs-` 클래스), 포스터 PNG(6.8MB), 포트폴리오 webp 10장, `인수인계.md`.
  본문은 `졸업스냅 프로젝트 본문 시작/끝`, `졸업스냅 포트폴리오 본문 시작/끝` 주석 사이.
- `magnum-store-gallery.zip` — 매그넘 갤러리 페이지 저장본. `css/base.css`,
  `css/section-{media-slideshow,image-with-text,gallery-product,multicolumn,rich-text}.css`,
  `fonts/instrumentsans_*.woff2`(SIL OFL), `인수인계.md`.
- zip은 한글 파일명이므로 `ditto -x -k`로 풀 것.

## 클라이언트 요청과 확정된 결정

1. ABOUT 하위에 졸업스냅 안내(`/about/graduation-snap`)와 포트폴리오(`/about/graduation-snap/portfolio`).
   데스크톱·모바일 메뉴 모두 RECRUITING 아래에 "졸업스냅 프로젝트".
2. 안내 페이지에 포트폴리오로 가는 대표 사진 링크(시안 5번 섹션의 hover 동작 그대로).
3. 대시보드에서 편집: 안내 페이지 사진(포스터·대표 사진)·문구 전부(제목, 인사말, 신청/촬영 기간,
   패키지 카드, 사진 제공 단계, A/B컷 설명, 유의 사항, 마지막 문구, 작가 표기)·신청/문의 링크,
   포트폴리오 사진(추가·삭제·순서). 기간은 날짜로 저장하고, 신청 종료일이 지나면 신청 버튼을
   "신청 마감"으로 비활성 표시한다(인수인계의 미정 사항에 대한 기본값).
4. 홈 히어로 대상을 대시보드에서 선택: 자동(최근 전시, 현재 동작) / 특정 전시 / 특정 활동 / 졸업스냅.
5. 디자인(사용자 확정: **공개 사이트 전체**, 대시보드는 제외):
   - 폰트: 영문 Instrument Sans(zip의 woff2 자체 호스팅, OFL 고지 포함) + 한글 Pretendard.
     Pretendard의 라틴 글리프는 Inter라 Inter로 바꾸면 변화가 없다.
   - 매그넘 배치: 화면 폭 큰 사진, 가운데 정렬 대문자 제목, 사진/글 좌우 교차(image-with-text),
     카드 테두리 대신 여백. 홈, 아카이브(활동 기록·전시회) 목록, 졸업스냅 페이지에 적용.
   - 제목 weight 500, 본문 400, 버튼 대문자 500(매그넘 테마 변수 기준).
   - `app/(home)/DESIGN.md`를 바뀐 규칙에 맞게 갱신.
6. donate 페이지의 "AI 티" 요소 제거: `rounded-*`, `shadow-*`, `border-l-4` 강조 막대,
   `font-mono` 계좌 표기, 카드 안의 카드, 가운데 둥근 상자. 사이트의 각진 1px 헤어라인 언어로.

## 구현 경로 (기존 recruiting-plan 기능을 그대로 따라 한다)

recruiting-plan이 연결된 파일 목록이 곧 체크리스트다:
`grep -rli "recruiting-plan\|recruitingPlan\|RecruitingPlan" --exclude-dir=node_modules .`

- API: `apps/api/src/platform/db/schema/` 새 테이블(싱글턴 페이지 + 포트폴리오 이미지),
  `apps/api/drizzle/0018_*.sql`, `features/graduation-snap/{contract,repository,routes}.ts`,
  `routes/index.ts`, `features/public/public.routes.ts`, 업로드 정책(새 업로드 종류),
  `lib/services/types.ts`, `data-service-composition.ts`, `docs/permissions.md`, OpenAPI 스냅샷, 테스트.
- 홈 히어로 설정: site-settings에 `heroFeatureType`/`heroFeatureId` 추가.
- contracts: `packages/contracts/src/api/graduation-snap.ts`, `api-contracts.ts`, `api-schemas.ts`,
  `contract-compatibility.types.ts`.
- Web: `features/public/services/public-read-service.ts`, `features/dashboard/{actions,services,api}`,
  `server/cache/tags.ts`, `server/security/api-proxy-prefixes.ts`,
  `app/(dashboard)/dashboard/settings/graduation-snap/`, `app/(home)/about/graduation-snap/`,
  `_components/site-nav-items.ts`, `sitemap.ts`, SEO/OG, e2e mock-api(`tests/e2e/mock-api/*`).
- 미디어 업로드는 `features/media/upload/` primitive 재사용(포트폴리오는 원본 픽셀 크기 저장 →
  CSS columns 배치에 비율 사용).
- 사진 기본값은 코드에 넣지 않는다. 사진이 없으면 시안의 `.gs-placeholder`를 보여 주고,
  배포 후 관리자가 zip의 사진을 대시보드에서 올린다(포스터는 압축해서 전달).

## 작업 나누기 (ccam agent, worktree 분리)

1. 백엔드+계약(졸업스냅 API, 히어로 설정 API) — 먼저.
2. 디자인(폰트, 공개 페이지 배치, donate 정리) — 1과 동시에. hero-showcase는 스타일만.
3. 웹 기능(졸업스냅 공개 페이지·대시보드·히어로 선택 UI) — 1·2가 dev에 들어간 뒤.
4. 리뷰 작업자에게 diff 전달, 이후 `pnpm quality` 직접 실행, dev → main PR.
