# yonyoung-api Architecture

## 요청 흐름

```text
Request
  → Hono middleware (requestId → logger → response timing → CORS → CSRF → security headers → session → 공개 경로 정규형 검사)
  → feature route (HTTP 계약 · 검증된 입력 읽기 · 응답 직렬화)
  → feature service / policy (권한 · sanitize · 감사 로그 · 도메인 불변식)
  → feature repository (Drizzle 쿼리 · row 매핑)
  → Cloudflare binding (D1 / R2 / KV / Durable Object)
```

`/api/public/*`의 GET/HEAD는 `src/index.ts`에서 별도의 `PublicApi` WorkerEntrypoint로 넘어간다.
Wrangler가 그 클래스에만 Workers Caching을 켜 두므로, 인증이 필요한 라우트는 캐시 조회 비용도
치르지 않고 캐시에 저장될 위험도 없다. 이 분리는 성능이 아니라 **보안 경계**다.

## 디렉터리 소유권

| 경로                     | 소유하는 것                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`           | Worker 진입점(wrangler `main`). `PublicApi` 엔트리포인트와 `scheduled` 핸들러                                                                                                |
| `src/app/`               | 조립. `createApp.ts`(미들웨어 순서), `routes.ts`(라우터 마운트 순서), `dependencies.ts`(`AppDependencies`와 기본 구현), `data-service.ts`, `middleware/`, `system/`, `docs/` |
| `src/features/<domain>/` | 한 도메인의 세로 단면. **core**: `*.model.ts` · `*.policy.ts` · `*.service.ts`. **adapter**: `*.contract.ts`(Zod/OpenAPI) · `*.routes.ts` · `*.repository.ts`와 그 밖의 파일 |
| `src/platform/`          | 인프라 어댑터. `db/`(D1 클라이언트·세션·재시도, `schema/`), `storage/`(R2 클라이언트·사용량·고아 정리), `auth/`(Better Auth, 세션, MCP 인증)                                 |
| `src/shared/` (kernel)   | 프레임워크를 모르는 공용 요소. `errors/`, `authorization/`, `content/`, `validation/`, `storage/`(오브젝트 키 규칙), `logging/`, `observability/`, `env/`                    |
| `src/shared/` (HTTP)     | Hono/OpenAPI를 아는 공용 요소. `http/`(라우트 가드·검증 입력 읽기·응답·공개 캐시), `openapi/`(공통 필드·스키마·응답 빌더)                                                    |
| `src/tests/`             | Node 환경 단위·라우트 테스트(평평한 구조), 공유 빌더(`test-helpers.ts`, `support/`), 스냅샷(`__snapshots__/`)                                                                |
| `tests/integration/`     | 실제 Workers 런타임(`@cloudflare/vitest-pool-workers`) 테스트                                                                                                                |

feature 안에서 core와 adapter는 **파일 이름**으로 갈린다. `<domain>.model.ts`, `<domain>.policy.ts`,
`<domain>.service.ts` 세 가지가 core이고, 나머지는 모두 adapter다.

## 의존 방향

```text
app  →  features  →  platform
          │            │
          └─ shared ◀──┘     (shared/http·openapi → shared kernel)
```

파일을 다섯 계층으로 나눈다. `tooling/check-boundaries.mjs`가 파일 경로로 분류한다.

| 계층       | 파일                                         | import 할 수 있는 것                                                                                                                                     |
| ---------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app`      | `src/index.ts`, `src/app/**`                 | 전부                                                                                                                                                     |
| `adapter`  | feature의 core가 아닌 파일                   | kernel, `shared/http`·`shared/openapi`, `platform`, 같은 feature 전부, 다른 feature의 `*.contract.ts` · `*.model.ts` · `audit/audit.service.ts`          |
| `core`     | `features/<d>/<d>.{model,policy,service}.ts` | kernel(`shared/env/` 제외), 같은 feature의 core, 같은 feature의 `*.contract.ts`(`import type`만), 다른 feature의 `*.model.ts` · `audit/audit.service.ts` |
| `platform` | `src/platform/**`                            | kernel, `shared/http`·`shared/openapi`, `platform`                                                                                                       |
| `kernel`   | `src/shared/**`(`http/`·`openapi/` 제외)     | kernel                                                                                                                                                   |

`shared/http`·`shared/openapi`는 kernel과 서로만 import 한다.

외부(npm) 패키지도 계층별로 제한된다.

- kernel은 `zod`, `xss`, `@yonyoung/contracts`(와 그 하위 경로), `node:crypto`만 import 한다.
  파일별 예외는 아래 "문서화된 예외"에 있다.
- core는 Hono(`hono`, `@hono/*`), Drizzle, Better Auth, AWS SDK, `cloudflare:workers`, MCP SDK, Scalar를
  import 하지 않는다.

**문서화된 예외**

- `features/audit/audit.repository.ts`는 다른 feature의 repository가 import 할 수 있는 유일한 repository다.
  모든 도메인 목록 응답의 `updatedBy`가 `listLatestAuditActorsByResourceId` 결과를 쓴다.
  adapter 중에서도 `*.repository.ts`만 허용된다.
- `shared/errors/queryError.ts`는 kernel이지만 `drizzle-orm/errors`의 `DrizzleQueryError`를 import 한다.
  `instanceof DrizzleQueryError`로 감싼 오류를 풀어 실제 D1 오류를 꺼내는 에러 헬퍼라서 kernel에 둔다.
- `shared/observability/sentry-handler.ts`, `sentry-options.ts`는 kernel이지만 `@sentry/cloudflare`를 import 한다.
- cross-feature import는 위 표의 네 종류(`*.contract.ts`, `*.model.ts`, `audit/audit.service.ts`,
  `*.repository.ts`에서만 `audit/audit.repository.ts`)가 전부다.
  다른 feature의 routes·repository·policy·service나 내부 파일은 import 하지 않는다.
  공유가 필요하면 `shared/`나 `platform/`으로 올린다.

### 강제 방법

- `pnpm boundaries`(`tooling/check-boundaries.mjs`) — 패키지 경계 검사에 이어 **API layer pass**가
  `apps/api/src`의 import를 검사한다(`src/tests/`는 제외). 상대 import는 파일로 풀어 위 매트릭스를,
  npm 패키지 import는 위 패키지 규칙(kernel 허용 목록과 파일별 예외, core 금지 목록)을 검사한다.
  core 파일은 feature 아래 깊이와 상관없이 이름(`*.model.ts` · `*.policy.ts` · `*.service.ts`)으로 가른다.
  `pnpm lint`가 이것을 먼저 실행한다.
- ESLint core 블록(`apps/api/eslint.config.mjs`) — `*.model.ts` · `*.policy.ts` · `*.service.ts`에
  같은 패키지 금지와 adapter 경로 import 금지를 건다. 편집기에서 먼저 알려 주는 용도이고,
  권위 있는 검사는 `pnpm boundaries`다. 금지 패키지 목록을 바꾸면 두 곳을 함께 고친다.
- `src/app`, `src/features`, `src/shared`에는 `no-explicit-any`가 error로 걸려 있다
  (OpenAPI 문서 병합 코드 `app/docs/enrich.ts`, `merge.ts`만 예외). `no-unsafe-*`는 `src/features`,
  `src/shared`에만 error다.

## 계층별 책임

### route (`<domain>.routes.ts`)

- `createRoute`로 HTTP 계약을 선언한다.
- 입력은 `readValidated(c, "json" | "param" | "query", <스키마>)`로 읽는다.
  라우트 계약이 이미 검증했으므로 핸들러에서 다시 `safeParse` 하지 않는다.
- 인증/권한은 `requireAuthenticatedActor` / `assertPermission`으로 처리한다.
- 핸들러가 여러 단계를 엮어야 하면 service 함수를 부르고, 응답 직렬화만 route에 남긴다.
- 실패는 `throw AppError.*`로 알린다. 전역 `errorHandler`가 표준 에러 봉투로 직렬화한다.

### service (`<domain>.service.ts`)

- 핸들러가 여러 저장소 호출·권한·감사 로그를 엮어야 하는 도메인에만 둔다(activities, attachments,
  exhibitions, users, audit, uploads). 엮을 것이 없으면 만들지 않는다.
- Hono `Context`를 모른다. 필요한 것은 `<Domain>ServicePorts` 타입으로 받는다.
- 데이터·스토어·환경 포트는 **인자 없는 getter**(`getData: () => ...`)다. route가 원래
  `getDataService(c)` / `dependencies.getX(c)`를 부르던 바로 그 자리에서 service가 getter를 부른다.
  `getDataService(c)`는 `c`에 캐시되지만 다른 `dependencies.getX(c)`는 부를 때마다 D1 세션을 만들기 때문에,
  호출 시점·횟수·순서를 바꾸면 요청당 D1 세션 수와 순서가 달라진다.

### policy (`<domain>.policy.ts`)

- 권한 판정, sanitize, 상태 전이, 입력 정규화처럼 **입출력 없는 순수 함수**.
  `AppError`를 던질 수 있다. 저장소나 바인딩은 인자로 받는 값 이상을 알지 못한다.

### model (`<domain>.model.ts`)

- 엔티티·입력 타입, repository **포트 타입**(`<Domain>Repository`), 도메인 에러, 상수.
- 이 feature의 순수 도메인 함수도 여기에 둘 수 있다(model도 core다).
  다른 feature가 import 할 수 있는 core 파일은 `*.model.ts`(와 `audit/audit.service.ts`)뿐이다.

### repository (`<domain>.repository.ts`)

- Drizzle 쿼리와 row → entity 매핑만 담당한다. model의 포트 타입을 구현한다.
- D1 제약을 흡수한다: `selectInChunks`(바인딩 파라미터 100개 한도), 일괄 삽입의 `database.batch`,
  레거시 컬럼 폴백.
- 원시 SQL은 `database.prepare(\`…\`).bind(…)` 형태를 지킨다(`d1-query-safety` 테스트가 검사한다).
- HTTP를 모른다. "없음"은 `null`/`false`로 돌려주고 상태 코드 판단은 호출한 쪽이 한다.

## DataService

`app/data-service.ts`의 `DataService`는 모든 도메인 repository 포트 타입의 교차 타입이고,
`createDbDataService`가 각 feature repository를 한 객체로 조립한다. `getDbDataService`는 D1 인스턴스별로
`WeakMap`에 캐시하고, `app/dependencies.ts`의 `getDataService(c)`가 요청당 한 번 `c.set("dataService")`로 붙인다.

feature가 필요한 부분만 `Pick<…>`으로 받으므로 service와 route는 `DataService` 전체를 알 필요가 없다.
그런데도 per-request 합성 객체로 남겨 두는 이유는, 요청 하나가 여러 도메인의 repository를 같은 D1 세션 위에서
쓰기 때문이다. 이것을 feature별 주입으로 쪼개면 요청당 D1 세션 수와 순서가 달라진다. 그래서 조립 지점은 `app/`에
한 곳으로 두고, feature는 이 파일을 import 하지 않고 자기 model의 포트 타입만 쓴다.

## 새 feature 추가하기

`src/features/<domain>/`에 다음을 만든다.

| 무엇을                    | 어디에                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| 엔티티·repository 포트    | `<domain>.model.ts` (항상 만든다)                                                             |
| Zod/OpenAPI 스키마        | `<domain>.contract.ts` (공통 파라미터는 `shared/openapi/common.contract.ts` 재사용)           |
| 라우트 + 핸들러           | `<domain>.routes.ts`                                                                          |
| 도메인 규칙/상태 전이     | `<domain>.policy.ts`                                                                          |
| 여러 단계 오케스트레이션  | `<domain>.service.ts` (핸들러가 실제로 엮을 때만)                                             |
| DB 접근                   | `<domain>.repository.ts`                                                                      |
| 테이블 정의               | `src/platform/db/schema/<domain>.ts` + `schema/index.ts`에 re-export                          |
| 라우터 등록               | `src/app/routes.ts` (등록 순서가 실행 순서이므로 기존 순서를 바꾸지 않는다)                   |
| DataService 노출(필요 시) | `src/app/data-service.ts`의 교차 타입과 `createDbDataService`                                 |
| 테스트                    | 라우트: `src/tests/<domain>.routes.test.ts` · 영속화: `src/tests/<domain>.repository.test.ts` |

## 회귀 가드

- `src/tests/openapi-contract.snapshot.test.ts`
  — 모든 오퍼레이션의 path/method/operationId/tags/security/params/body/response와 component
  스키마 이름을 스냅샷으로 고정한다. 구조 리팩터링만으로 이 스냅샷이 바뀌면 안 된다.
- `src/tests/route-table.snapshot.test.ts`
  — 라우트·미들웨어 등록 **순서**를 고정한다. OpenAPI 스냅샷은 정렬해서 저장하므로 순서 변화를
  잡지 못한다. 공개 경로 정규형 검사(`app/middleware/canonical-public-path.ts`)가 모든 라우터 마운트보다
  먼저 등록되어 있다는 것도 이 순서로 지킨다. 그래서 공개 핸들러는 어느 feature 라우터에 있어도 검사를 거치지만,
  경로는 `/api/public/` 아래에 있어야 한다(검사·`PublicApi` 엔트리포인트·세션/CSRF 생략이 모두 경로로 가른다).
- `src/tests/d1-query-safety.test.ts`
  — `src/` 전체에서 원시 D1 SQL에 런타임 값을 보간하지 않는지 전수 검사한다.
  가변 개수 바인딩 자리표시자(`${placeholders}`)만 예외로 허용한다.
- `pnpm db:generate`가 "No schema changes"를 내는지 확인하면 스키마 파일 재배치가
  마이그레이션에 영향을 주지 않았음을 보장할 수 있다.
- `vi.mock` 경로 주의: 모듈을 옮기면 `vi.mock("<경로>")`도 같은 커밋에서 새 경로로 바꾼다.
  경로가 낡으면 오류 없이 mock만 풀려서 테스트가 실제 구현을 부른 채 통과할 수 있다.
  `vitest.config.ts`의 coverage `exclude`도 옮긴 파일을 따라간다.
