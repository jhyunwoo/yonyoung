# 웹 vinext·Cloudflare Workers 이전 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `apps/web`을 vinext로 옮겨 Worker `yonyoung-web`으로 배포하고, API와 서비스 바인딩으로 잇고, `yonyoung.moveto.kr`(SaaS 폴백 오리진)과 `yonyoung.yonsei.ac.kr`(커스텀 호스트네임)에서 서비스한다.

**Architecture:** vinext(Vite 플러그인)가 Next App Router를 다시 구현하고 `@vinext/cloudflare`가 Worker 빌드·배포를 맡는다. 데이터 캐시는 KV(`kvDataAdapter`), API 호출은 `env.API` 서비스 바인딩(로컬·테스트는 `API_BASE_URL` fetch). Cloudflare for SaaS로 학교 도메인을 CNAME만으로 붙인다.

**Tech Stack:** vinext 1.4.x, `@vinext/cloudflare`, Vite, `cf/config`(`cloudflare.config.ts`), Wrangler 4, Vitest, Playwright, ego-browser(Cloudflare 대시보드).

**Spec:** `docs/superpowers/specs/2026-12-20-cloudflare-vinext-migration-design.md`

## Global Constraints

- 브랜치 `feat/cloudflare-vinext`에서만 작업한다. dev·main에 머지하지 않는다(머지는 사용자 결정).
- `cacheComponents: true`, `partialPrefetching: true`, `instant` export를 유지한다(B). cacheComponents 때문에 빌드·테스트·실동작이 실패하면 A(둘 다 끄고 `'use cache'`·`cacheTag`·`updateTag`만 KV로 유지)로 바꾸고, 재현 방법과 오류를 spec의 "접근 방식" 아래에 적는다.
- Worker 이름 `yonyoung-web`, 서비스 바인딩 이름 `API` → 서비스 `yonyoung-api`, KV 바인딩 `VINEXT_KV_CACHE`.
- Cloudflare Images 바인딩(유료)을 쓰지 않는다. R2 이미지는 지금 로더와 같은 `/cdn-cgi/image/...` 주소로 낸다.
- Dokploy 운영·데모, `Dockerfile`, API 동작은 건드리지 않는다.
- 운영 Worker 배포, `yonyoung.moveto.kr` 레코드 변경, 시크릿 입력, SaaS 설정 직전에는 사용자에게 알린다. DNS·SaaS는 ego-browser로 대시보드에서 한다(`ego-browser skill` 먼저 실행).
- 작업 하나 끝날 때마다 커밋한다. 커밋 메시지는 기존 형식(`type(scope): 한국어 설명`) + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. 관리자가 저장한 뒤 다른 isolate가 낸 공개 페이지도 바로 바뀌어야 한다(KV 태그 무효화) — Task 6 e2e `@public-cache-write`와 Task 7 운영 스모크에서 확인.
2. 방문자가 보낸 `x-real-ip`/`x-forwarded-for`로 IP를 속일 수 없어야 한다 — Task 2 테스트.
3. 서비스 바인딩이 없을 때(로컬 dev, e2e)도 API 호출이 `API_BASE_URL`로 그대로 돼야 한다 — Task 3 테스트.
4. `generateStaticParams`에 없는 새 기록·전시 id 페이지와 그 OG 이미지가 런타임에 렌더돼야 한다(OpenNext #1518 같은 멈춤 없음) — Task 6 e2e에 추가.
5. `fill` 이미지·`priority` 이미지·로컬 `/public` 이미지가 지금처럼 보여야 한다 — Task 4 컴포넌트 테스트.

---

### Task 1: vinext·Cloudflare 골격 (B 설정)

**Files:**

- Create: `apps/web/vite.config.ts`, `apps/web/cloudflare.config.ts`
- Modify: `apps/web/package.json`(scripts·devDeps), `apps/web/tsconfig.json`(`.cloudflare/types` include), `apps/web/turbo.json`(build outputs), `apps/web/.gitignore` 또는 루트 `.gitignore`(`.cloudflare/`, `dist/`)

**Interfaces:**

- Produces: `pnpm --filter @yonyoung/web build`(vinext 빌드), `dev`(vinext dev), `start`(빌드 결과를 로컬 workerd로 서빙, 포트 인자 받음), `deploy`(`@vinext/cloudflare deploy`). Worker env에 `ASSETS`, `VINEXT_KV_CACHE`, `API`(service), text `NEXT_PUBLIC_SITE_URL`·`SENTRY_ENVIRONMENT`, secret `PROXY_CLIENT_IP_SECRET`·`SENTRY_DSN`, 그리고 로컬 대체용 text `API_BASE_URL`.

- [ ] **Step 1:** `cd apps/web && pnpm dlx --package vinext@1.4.9 --package vite vinext init --platform=cloudflare --data-cache=kv --cdn-cache=data-cache --image-optimization=none`로 생성물을 본다(init 플래그가 다르면 `--help` 기준으로 같은 선택). 생성된 파일을 위 Interfaces에 맞게 손본다. `next.config.ts`는 그대로 둔다.
- [ ] **Step 2:** KV 네임스페이스를 만든다: `pnpm --filter @yonyoung/api exec wrangler kv namespace create yonyoung-web-cache` → id를 `cloudflare.config.ts`에 넣는다.
- [ ] **Step 3:** 빌드: `API_BASE_URL=http://127.0.0.1:4010 node tooling/run-with-web-mock-api.mjs pnpm --filter @yonyoung/web build` → 성공. 실패 원인이 cacheComponents/PPR이면 Global Constraints의 A로 바꾸고 기록한다. 다른 원인은 고친다.
- [ ] **Step 4:** `pnpm --filter @yonyoung/web typecheck` 통과(스크립트가 `next typegen`을 쓰면 vinext에 맞는 대체로 바꾼다).
- [ ] **Step 5:** 로컬 서빙: mock API(`pnpm --filter @yonyoung/web exec tsx tests/e2e/mock-api/server.ts`)를 띄우고 `start`로 3005 포트에서 `/`, `/archive/records`, `/dashboard`(로그인 페이지로 리다이렉트) 응답 200/307 확인.
- [ ] **Step 6:** 커밋 `build(web): vinext 와 Cloudflare Worker 구성으로 웹을 빌드하기`.

### Task 2: Workers에서 안 되는 서버 코드 고치기

**Files:**

- Modify: `apps/web/features/seo/server/og-card.tsx`, `apps/web/features/dashboard/server/dashboard-runtime-meta.ts`, `apps/web/server/http/client-ip-headers.ts`, `apps/web/vite.config.ts`(define)
- Test: `apps/web/tests/unit/features/dashboard/dashboard-runtime-meta.test.ts`, `apps/web/tests/unit/server/http/client-ip-headers.test.ts`, OG 카드 테스트(없으면 `apps/web/tests/unit/features/seo/og-card.test.ts` 생성)

**Interfaces:**

- Produces: 빌드 시점 상수 `__YONYOUNG_BUILD_META__: { webVersion: string; apiVersion: string; gitSha: string | null; builtAt: string }`(vite `define`), `dashboard-runtime-meta`의 기존 export 시그니처 유지. `client-ip-headers`의 기존 export 시그니처 유지.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `client-ip-headers`: `cf-connecting-ip: 203.0.113.7`과 `x-real-ip: 198.51.100.1`, `x-forwarded-for: 198.51.100.2`가 함께 오면 `203.0.113.7`. `cf-connecting-ip`가 없으면 IP 없음(undefined/null, 기존 반환형 그대로) — `x-real-ip`·`x-forwarded-for`로 대체하지 않는다.
  - `dashboard-runtime-meta`: `node:child_process`·`node:fs`를 import하지 않고(모듈 mock이 호출되지 않음) define 값을 그대로 돌려준다.
  - OG 카드: `fs`를 쓰지 않고 폰트·로고 바이트를 얻는다(`node:fs` mock 미호출, 결과 ImageResponse 생성 성공).
- [ ] **Step 2:** `pnpm --filter @yonyoung/web test:unit -- client-ip-headers dashboard-runtime-meta og-card` → FAIL.
- [ ] **Step 3:** 구현. OG 폰트·로고는 Vite 자산 import(`?arraybuffer`를 지원하지 않으면 `?url` + 같은 Worker의 `ASSETS` fetch)로 바꾼다. 런타임 메타는 `vite.config.ts`에서 git·package.json을 읽어 define. IP는 `cf-connecting-ip`만 읽는다. 대시보드 교내망 버튼(`165.132.`)과 텔레메트리 예산은 이 함수를 쓰므로 따로 고치지 않는다.
- [ ] **Step 4:** 같은 명령 → PASS, 전체 `test:unit` PASS.
- [ ] **Step 5:** 커밋 `fix(web): Workers 에서 파일·git 을 읽지 않고 방문자 IP 는 cf-connecting-ip 로 받기`.

### Task 3: API 서비스 바인딩

**Files:**

- Create: `apps/web/server/http/api-fetch.ts`, `apps/web/server/platform/worker-env.ts`, `apps/web/tests/stubs/cloudflare-workers.ts`
- Modify: `apps/web/server/env.ts`, `apps/web/server/http/fetch-with-timeout.ts`, `apps/web/features/auth/server/auth-server.ts`, `apps/web/features/auth/server/auth-guard.ts`, `apps/web/shared/http/admin-request.ts`, `apps/web/shared/http/http.ts`, `apps/web/server/http/auth-metadata-proxy.ts`, `apps/web/app/api/[...path]/route.ts`, `apps/web/app/api/auth/[...path]/route.ts`(실제 API 대상 fetch만), `apps/web/vitest.config.ts`(alias `cloudflare:workers` → stub)
- Test: `apps/web/tests/unit/server/http/api-fetch.test.ts`

**Interfaces:**

- Produces:
  - `getWorkerEnv(): { API?: { fetch(request: Request): Promise<Response> } }` (`worker-env.ts`, `import { env } from "cloudflare:workers"`만 여기서 한다)
  - `apiFetch(input: string | URL, init?: RequestInit): Promise<Response>` (`api-fetch.ts`): `input`의 origin이 `getApiBaseUrl()`의 origin이고 `API` 바인딩이 있으면 `env.API.fetch(new Request(input, init))`, 아니면 전역 `fetch(input, init)`.
  - `API_BASE_URL`은 바인딩이 있으면 선택값이 되고 기본값 `https://yonyoung-api.internal`.
- Consumes: Task 1의 `API` 바인딩.

- [ ] **Step 1: 실패하는 테스트**: (a) 바인딩 있음 + `https://yonyoung-api.internal/api/public/x` → `API.fetch`가 같은 URL·method·headers의 Request로 1번 호출, 전역 fetch 미호출. (b) 바인딩 없음 + `API_BASE_URL=http://127.0.0.1:4010` → 전역 fetch가 그 URL로 호출. (c) API가 아닌 origin(`https://storage.yonyoung.moveto.kr/...`) → 바인딩이 있어도 전역 fetch. (d) `duplex: "half"` 스트림 body가 바인딩 경로에서도 전달된다.
- [ ] **Step 2:** `pnpm --filter @yonyoung/web test:unit -- api-fetch` → FAIL.
- [ ] **Step 3:** 구현하고, API를 부르는 서버 fetch를 모두 `apiFetch`로 바꾼다(`grep -rn "getApiBaseUrl()" apps/web` 결과 전부). 브라우저 코드는 바꾸지 않는다.
- [ ] **Step 4:** `test:unit` 전체 PASS, `typecheck` PASS.
- [ ] **Step 5:** 커밋 `feat(web): API 를 서비스 바인딩으로 부르고 로컬에서는 API_BASE_URL 로 부르기`.

### Task 4: 이미지 — 커스텀 로더를 컴포넌트로 옮기기

**Files:**

- Create: `apps/web/shared/ui/app-image.tsx`("use client")
- Modify: `apps/web/features/media/model/cloudflare-image-loader.ts`(export 추가만), `next/image`를 import하는 19개 파일(`grep -rl 'from "next/image"' apps/web/app apps/web/features apps/web/shared apps/web/components`)
- Test: `apps/web/tests/component/app-image.test.tsx`, 로더 단위 테스트에 `buildCdnSrcSet` 케이스

**Interfaces:**

- Produces: `AppImage(props: ImageProps)` — `next/image`의 `Image`와 같은 props. `buildCdnSrcSet(src: string, widths: readonly number[], quality?: number): string | null`(로더 파일, 변환 대상이 아니면 null). 폭 후보는 `next.config.ts`의 `deviceSizes [640, 828, 1080, 1440, 1920]` + `imageSizes [128, 256, 384]`.

- [ ] **Step 1: 실패하는 테스트**
  - `buildCdnSrcSet("<CDN>/api/public/media/a.jpg", [640, 1080])` → `".../cdn-cgi/image/width=640,...a.jpg 640w, .../width=1080,...a.jpg 1080w"`(기존 로더 URL 형식 그대로). 로컬 `/logo.png` → null.
  - `AppImage`: R2 src + `sizes="100vw"` → `<img>`에 위 형식 srcSet과 `sizes`, `src`는 최대 폭 변환본. `fill` → 부모를 채우는 absolute 스타일. `priority` → `fetchpriority="high"`·`loading="eager"`. 로컬 src → next/image 경로 그대로(`src="/logo.png"`).
- [ ] **Step 2:** `pnpm --filter @yonyoung/web test:unit -- app-image cloudflare-image-loader` → FAIL.
- [ ] **Step 3:** 구현, 19개 파일의 `Image` import를 `AppImage`로 바꾼다. `getImageProps`를 쓰는 곳이 있으면 같은 srcSet 함수로 맞춘다.
- [ ] **Step 4:** 테스트 PASS, `typecheck` PASS.
- [ ] **Step 5:** 커밋 `fix(web): vinext 가 무시하는 이미지 로더를 컴포넌트로 옮겨 R2 이미지를 계속 엣지에서 변환하기`.

### Task 5: 정적 파일 헤더·Sentry

**Files:**

- Create: `apps/web/public/_headers`, `apps/web/scripts/upload-sourcemaps.mjs`
- Modify: `apps/web/package.json`(build 뒤 업로드 단계), `apps/web/tests/unit/next-config-security.test.ts`(필요 시 `_headers` 검사 추가)

**Interfaces:**

- Consumes: `next.config.ts`의 `securityHeaders`·Cache-Control 값(같은 값을 `_headers`에 쓴다. 테스트가 두 곳이 같은지 확인).

- [ ] **Step 1: 실패하는 테스트**: `_headers`를 파싱해 `/theme-init.js` 등 `next.config.ts` 두 번째 headers 항목의 파일에 `Cache-Control: public, max-age=3600, stale-while-revalidate=86400`가, `/*`에 `securityHeaders` 전부가 같은 값으로 있다.
- [ ] **Step 2:** 실행 → FAIL. **Step 3:** 구현. 소스맵 업로드는 `SENTRY_AUTH_TOKEN`이 있을 때만 `sentry-cli sourcemaps inject/upload` 후 `.map` 삭제. **Step 4:** PASS + 로컬 `start` 후 `curl -sI http://127.0.0.1:3005/theme-init.js`에 Cache-Control 확인.
- [ ] **Step 5:** 커밋 `fix(web): 정적 파일에도 보안 헤더와 캐시 정책을 붙이고 소스맵은 빌드 뒤 올리기`.

### Task 6: 테스트·CI를 vinext 위에서 돌리기 (B/A 판정)

**Files:**

- Modify: `apps/web/playwright.config.ts`(webServer 명령: `.next/cache` 삭제 대신 빌드 산출물 삭제 → vinext build → start 3005), `apps/web/turbo.json`, `.github/workflows/ci.yml`(빌드 산출물 경로), `apps/web/tests/e2e/`(Review Focus 4)
- Test: e2e 신규 `archive-runtime-id.spec.ts`

- [ ] **Step 1: 실패하는 테스트**: mock API에 빌드 뒤 추가된(정적 params에 없는) 기록 id로 `/archive/records/<id>`와 `/archive/records/<id>/opengraph-image`가 10초 안에 200(이미지는 `image/png`)으로 응답.
- [ ] **Step 2:** `pnpm --filter @yonyoung/web test:e2e:full` 실행. cacheComponents 원인의 실패(멈춤, 셸 불일치, 무효화 안 됨)가 있으면 A로 바꾸고 spec에 기록한 뒤 다시 돌린다.
- [ ] **Step 3:** 전체 통과까지 고친다. 루트 `pnpm quality` 통과.
- [ ] **Step 4:** 커밋 `test(web): e2e 와 CI 를 vinext 빌드 위에서 돌리기`.

### Task 7: Cloudflare 배포·도메인 (사용자 확인 후)

**Files:**

- Modify: `docs/deployment-and-cutover.md`(웹 Cloudflare 절), `cloudflare.config.ts`(routes)

- [ ] **Step 1:** 사용자에게 받기: Dokploy 운영 웹의 `PROXY_CLIENT_IP_SECRET`, `SENTRY_DSN` 등 시크릿 값, `NEXT_PUBLIC_*` 빌드 값, Workers Paid 여부. `wrangler secret put`으로 넣는다.
- [ ] **Step 2:** 운영 빌드 값으로 `pnpm --filter @yonyoung/web deploy`. `https://yonyoung-web.<account>.workers.dev`에서 `/`, `/archive/records`, 기록 상세, OG 이미지, `/api/public/...` 프록시가 200.
- [ ] **Step 3 (ego-browser):** `moveto.kr` 존에서 `yonyoung.moveto.kr` A(DNS only)를 프록시된 `AAAA 100::`로 바꾼다 → SSL/TLS → Custom Hostnames에서 Cloudflare for SaaS를 켜고 폴백 오리진 `yonyoung.moveto.kr` → 커스텀 호스트네임 `yonyoung.yonsei.ac.kr`(DCV: TXT) 추가 → 사전 검증 TXT와 DCV TXT 값을 받아 둔다.
- [ ] **Step 4:** Worker 라우트 `yonyoung.moveto.kr/*`, `yonyoung.yonsei.ac.kr/*` → `yonyoung-web`(config에 두고 재배포). `https://yonyoung.moveto.kr` 스모크(Step 2 목록) + 관리자 저장 후 공개 화면 갱신은 전환 뒤 확인 항목으로 둔다(로그인은 `BETTER_AUTH_URL`이 학교 도메인이라 전환 뒤에만 가능).
- [ ] **Step 5:** 문서 갱신·커밋 `docs: 웹 Cloudflare 배포와 학교 도메인 전환 절차 적기`.

### Task 8: 학교 DNS 변경 요청서

**Files:**

- Create: `docs/dns-change-request-yonsei.md`

- [ ] **Step 1:** Task 7 Step 3에서 받은 실제 값으로 작성: 현재 `yonyoung.yonsei.ac.kr A 129.154.50.184` 삭제 → `CNAME yonyoung.moveto.kr`, TXT `_cf-custom-hostname.yonyoung.yonsei.ac.kr`, TXT `_acme-challenge.yonyoung.yonsei.ac.kr`, 순서(TXT 먼저 → 검증 완료 알림 → A 삭제와 CNAME 추가), TTL 권장(300), 되돌리기(CNAME 삭제 → A 129.154.50.184 복구), 담당자 연락처 자리.
- [ ] **Step 2:** 커밋, `git push -u origin feat/cloudflare-vinext`.
