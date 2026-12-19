# yonyoung-web Architecture

## 계층과 소유권

| 경로                 | 소유하는 것                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`               | 라우팅, 레이아웃, 메타데이터, Server Component 조립, React 컴포넌트(`app/_components`, `app/(home)/_components`, `app/(dashboard)/_components`) |
| `features/<domain>/` | 도메인 로직. `model`·`server`·`actions`·`client` 네 계층으로만 나눈다. React 컴포넌트는 두지 않는다                                             |
| `server/`            | 서버 플랫폼 인프라. API 프록시 allowlist, 캐시 태그, 보안 헤더, 요청 컨텍스트, 서버 관측                                                        |
| `shared/`            | 도메인 없는 공용 요소. `http/`, `react/`, `observability/`, `security/`, `utils/`                                                               |
| `components/`        | 디자인 시스템 프리미티브(shadcn `ui/` 등)                                                                                                       |
| `lib/`               | shadcn `cn` 하나뿐(`utils.ts`)                                                                                                                  |

### feature 계층

각 feature 는 `features/<feature>/{model,server,actions,client}/` 안에만 파일을 둔다.

| 계층       | 들어가는 것                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `model/`   | 순수 TS. 규칙·계산·타입·상수. 프레임워크, 런타임 API(`fetch`/`window` 등), 지시어가 없다            |
| `server/`  | 서버 전용 코드(읽기 서비스, 인증 가드, 쓰기 코어). 모든 파일이 `import "server-only";` 로 시작      |
| `actions/` | `"use server"` 모듈만. 모든 파일이 `"use server"` 로 시작하고, export 는 모두 서버 액션이다         |
| `client/`  | 브라우저 코드(훅, 브라우저 API, 클라이언트 API 게이트웨이, 업로드). 서버에는 `actions/` 로만 닿는다 |

feature 에는 React 컴포넌트가 없다. 화면은 `app/` 의 route 컴포넌트가 조립한다.

## 의존 방향

feature 사이의 의존 그래프는 아래 하나뿐이다. 화살표 오른쪽만 import 할 수 있다.

```text
auth → ∅
media → ∅
seo → media
public → media
dashboard → auth, media
```

계층 사이는 아래 표를 따른다. 행이 열을 import 할 수 있으면 O 다(같은 feature 안, 위 그래프가 허용하는 feature 만).

| import 하는 쪽 \ 대상 | app | model | server | actions | client | server 플랫폼 | shared | components/lib |
| --------------------- | --- | ----- | ------ | ------- | ------ | ------------- | ------ | -------------- |
| `app`                 | -   | O     | O      | O       | O      | O             | O      | O              |
| `model`               | X   | O     | X      | X       | X      | X             | 순수만 | X              |
| `server`              | X   | O     | O      | X       | X      | O             | O      | X              |
| `actions`             | X   | O     | O      | O       | X      | O             | O      | X              |
| `client`              | X   | O     | X      | O       | O      | X             | O      | O              |
| `server/` 플랫폼      | X   | X     | X      | X       | X      | O             | O      | X              |
| `shared/`             | X   | X     | X      | X       | X      | X             | O      | X              |
| `components/`, `lib/` | X   | X     | X      | X       | X      | X             | O      | O              |

세부 규칙:

- `model` 의 "순수만" 은 `shared/` 중에서도 `shared/react`, `shared/observability`, `shared/http/admin-request` 를 뺀 순수 유틸리티다.
- `model` 은 `react`·`next`·`node:*`·`server-only` 같은 프레임워크 패키지도 import 하지 않는다.
- `client` 는 `app` 과 서버 플랫폼을 끌어오지 않고, `next/headers`·`next/cache`·`node:*` 같은 서버 전용 API 도 쓰지 않는다.
- `server`·`actions` 는 `components/`·`lib/`·`app` 을 모른다. `shared/react` 훅도 쓰지 않는다.
- 같은 feature 안에서도 `client` 가 `server` 에 닿는 길은 `actions/` 의 서버 액션뿐이다.
- **`import type` 도 똑같이 막는다.** 계층을 넘어 함께 쓰는 타입은 `model` 에 둔다.
- 정적 `import` 뿐 아니라 동적 `import()`/`require()` 와 `../`·`./../` 같은 상위 경로 상대 import 도 막는다. 계층 규칙은 경로 철자로 우회할 수 없다. 모든 import 는 `@/…` 별칭을 쓴다.
- 그래프에 없는 feature 는 기본적으로 금지다. 새 feature 는 `FEATURE_DEPENDENCIES` 에 올리기 전까지 import 할 수 없다.

### 강제 방식

- `eslint.config.mjs` — `no-restricted-imports` 규칙을 feature × 계층 조합마다 생성한다. 상위 경로(`../`) 금지, 패키지 경계 패턴(`@yonyoung/eslint-config/next`), 계층별 금지 패턴을 합친다. feature 그래프의 단일 원본은 이 파일의 `FEATURE_DEPENDENCIES` 다. `no-restricted-syntax` 가 동적 `import()`/`require()` 를 같은 경계로 막고, `model` 에는 `fetch`·`window` 같은 런타임 전역을 금지한다.
- `tests/unit/app-shared/architecture-layout.test.ts` — lint 가 못 잡는 구조를 정적으로 검사한다.
  - feature 파일은 모두 `FEATURE_DEPENDENCIES` 에 있는 feature 의 `model`·`server`·`actions`·`client` 안에 있다(새 feature 를 `FEATURE_DEPENDENCIES` 에 올리지 않으면 lint 와 이 테스트가 함께 실패한다).
  - `actions/` 파일은 `"use server"` 로, `server/` 파일은 `import "server-only";` 로 시작한다.
  - `model/` 파일에는 `"use client"`·`"use server"`·`"use cache"` 지시어가 없다.
  - 테스트의 `vi.mock`/`import()` 경로 문자열이 실제 파일을 가리킨다.

## 데이터 읽기

### 공개 페이지

`features/public/server/public-read-service.ts` — `"use cache"` + `cacheLife` +
`cacheTag(CACHE_TAGS.public.*)`. 모든 `"use cache"` 스코프에 `cacheLife` 를 명시한다.

### 관리자 화면

`features/dashboard/server/admin-read-service.ts` — 항상 `cache: "no-store"` 다.
권한별로 응답이 갈리는 데이터를 캐시에 남기면 안 되기 때문이다.

읽기 결과는 판별 가능한 union 이다.

```ts
type AdminReadResult<T> = { ok: true; data: T } | { ok: false; error: AdminReadError };
```

**실패를 빈 배열이나 null 로 바꾸지 않는다.** 호출부가 "데이터가 없음"과 "읽지 못함"을
구분할 수 있어야 화면에서 빈 상태와 오류 상태를 다르게 보여 줄 수 있다.
오류 표시는 `app/(dashboard)/_components/admin-read-error.tsx` 를 쓴다.

응답은 `@yonyoung/contracts`의 공개 subpath가 제공하는 Zod 스키마로 런타임 검증한다. 계약과 다른 응답은
성공으로 취급하지 않는다(`invalid_response`).

## 데이터 쓰기

`features/dashboard/actions/*` 의 Server Action. 이 폴더에는 `"use server"` 모듈만 둔다.
공통 코어는 `features/dashboard/server/admin-write-core.ts`(`writeRequest`)다.
권한 판정은 둘로 나뉜다. 순수 정책은 `features/dashboard/model/admin-write-access.ts`,
`forbidden()` 을 부르는 서버 쪽 단언은 `features/dashboard/server/admin-write-access.ts` 다.
각 도메인 파일이 자기 mutation 의 실제 구현을 소유한다 — path · method · request/response
스키마 · accessScope · **무효화할 캐시 태그**가 모두 그 파일에 있다.

쓰기 성공 시 `updateTag` 로 관련 admin/public 태그를 모두 무효화한다(`server/cache/tags.ts`).
태그를 하나라도 빠뜨리면 공개 페이지가 낡은 내용을 계속 보여 준다.

## Server / Client 경계

Server Component 가 기본이다. Client Component 는 다음이 필요할 때만 쓴다.

- 사용자 입력 상태(검색 · 필터 · 선택 · 폼 초안)
- 브라우저 API(objectURL, matchMedia, localStorage, 포커스)
- 애니메이션/인터랙션

**초기 데이터를 가져오려고 Client Component 를 만들지 않는다.** 서버에서 읽어
props 로 내려준다.

```text
Server page
  → 권한 확인 · 읽기 · 리다이렉트/404 판정
  → 직렬화 가능한 초기 데이터
  → Client 상호작용 컴포넌트
```

### effect 로 상태를 되돌리지 않기

`react-hooks/set-state-in-effect` · `purity` · `refs` 가 전역으로 켜져 있다.

- prop 이 바뀔 때 상태를 초기화하려면 `shared/react/use-reset-on-change.ts` 를 쓴다.
  effect 로 나중에 되돌리면 잘못된 상태로 한 프레임이 먼저 그려진다.
- hydration 완료 여부는 `shared/react/use-is-mounted.ts` 를 쓴다.
- 렌더 단계에서 계산할 수 있는 값은 state 로 복제하지 않는다.

정말 불가피한 경우에만 한 줄짜리 disable 을 쓰고, 왜 필요한지 한국어 주석으로 남긴다.
현재 남아 있는 예외는 세 곳뿐이다(테마 dataset 읽기, 갱신 시각 표시 2곳).

## 미디어 업로드

공용 primitive 는 `features/media/client/` 가 소유하고, 순수 계산은 `features/media/model/` 에 있다.

| 파일                                | 역할                                             |
| ----------------------------------- | ------------------------------------------------ |
| `client/use-selected-image-file.ts` | 단일 이미지 선택 + objectURL 수명                |
| `client/use-image-upload-state.ts`  | 세부 이미지 목록(추가 · 삭제 · 정렬 · 중복 제거) |
| `model/weighted-upload-progress.ts` | 대표 1 : 세부 N 가중 진행률                      |
| `client/detail-image-upload.ts`     | 원본 픽셀 크기 측정 + 일괄 업로드                |
| `client/presign-upload.ts`          | 이미지 1장의 presign 요청과 업로드               |
| `client/presign-upload-batch.ts`    | 여러 이미지의 presign 요청과 일괄 업로드         |

Activity 와 Exhibition 은 이 primitive 를 공유하지만 **저장 흐름 자체는 합치지 않는다.**
생성과 수정의 의미가 다르고(부분 실패 복구 · sortOrder 재배치), 억지로 하나의
GenericForm 으로 묶으면 도메인 규칙이 조건문 속으로 사라진다.

원본 픽셀 크기를 함께 저장하는 이유는 공개 갤러리가 justified rows 레이아웃을
그리려면 서버가 각 사진의 비율을 알아야 하기 때문이다.

## 새 dashboard 도메인 추가하기

| 무엇을                | 어디에                                                       |
| --------------------- | ------------------------------------------------------------ |
| API 타입 + Zod 스키마 | `../../packages/contracts/src/api/<domain>.ts`의 공개 export |
| 서버 읽기             | `features/dashboard/server/admin-read-service.ts`            |
| 서버 쓰기             | `features/dashboard/actions/<domain>.ts`                     |
| 클라이언트 API        | `features/dashboard/client/admin-api.ts`                     |
| 캐시 태그             | `server/cache/tags.ts`                                       |
| 순수 계산             | `features/dashboard/model/*.ts` (단위 테스트 대상)           |
| 화면                  | `app/(dashboard)/...`                                        |
| 새 API prefix         | `server/security/api-proxy-prefixes.ts` allowlist            |

### `admin-api.ts` 를 도메인별로 쪼개지 않은 이유

182줄이고 각 항목이 `adminRequest` 한 줄 래퍼이거나 `bindAdminWriteAction` 이다.
예전 `action-results` 의 결과 해석(`unwrapAdminWriteActionResult` ·
`bindAdminWriteAction`)을 합쳤고, 페이지뷰 읽기 2개(`getVisitorInsights` ·
`getDashboardPageViewStats`)도 여기서 맡는다. 쓰기 구현은 이미
`features/dashboard/actions/` 에서 도메인별로 나뉘어 있고, 읽기는 점점 서버
(`admin-read-service`)로 옮겨 가는 중이다. 지금 도메인별 파일로 쪼개면 45개 호출부만
바뀌고 얻는 문맥 축소는 거의 없다.

## 회귀 가드

- `tests/unit/app-shared/button-testid-contract.test.ts`
  — 모든 button 류 요소가 kebab-case `data-testid` 를 갖는지 정적 검사.
- `tests/unit/app-shared/architecture-layout.test.ts`
  — feature 계층 배치, `"use server"`/`server-only` 첫 문장, model 지시어 금지, 테스트 경로 문자열 정합성. (import 방향은 ESLint 가 강제한다.)
- `tests/unit/server/security/api-proxy-prefixes.test.ts`
  — 프록시 allowlist 누락 검사.
- `tests/unit/features/media/cloudflare-image-loader.test.ts`
  — 커스텀 이미지 로더가 `/_next/image` 로 URL 을 만들지 않는지 고정.
- `tests/unit/features/seo/opengraph-image-routes.test.ts`
  — OG 이미지 라우트 계약.
- `tests/e2e/**` — 프로덕션 빌드 결과로 실행. 소스 수정 후 재실행이 필요하다.
