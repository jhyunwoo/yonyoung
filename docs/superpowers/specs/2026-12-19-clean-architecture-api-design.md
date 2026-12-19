# apps/api + packages/contracts — Clean Architecture Design Spec

Scope: `apps/api` (Hono Worker). `packages/contracts` is analysed but **not changed**: no defect there justifies touching a package that web shares (see §4). All paths below are relative to `apps/api/src/` unless they start with `apps/`, `packages/`, `tooling/` or `docs/`.

## 1. Current state: what blocks maintainability

### 1.1 Five homes for infrastructure, one of them a grab-bag

- `lib/` holds 40 files and about 9.6K lines that mix five concerns:
  - pure rules: `lib/authorization/policy.ts`, `lib/views/page-view-target.ts`
  - HTTP helpers: `lib/http/*`
  - infrastructure adapters: `lib/storage/presign.ts`, `lib/db/d1-*.ts`, `lib/auth.ts`
  - OpenAPI documentation text: `lib/openapi/descriptions.ts`, 1,177 lines
  - composition: `lib/services/dependencies.ts`

  `docs/architecture.md` itself calls it "horizontal layers not yet moved to features".

- The DB layer is spread over three directories:
  - `infra/db/client.ts` (drizzle client)
  - `lib/db/index.ts:1-4`, a 5-line pass-through over `infra/db/client.createDb`
  - `lib/db/{d1-client,d1-retry,d1-session,factory}.ts`
  - `platform/db/*`

  On top of that, `platform/db/batch.ts:2` imports `lib/db`, which imports `infra/db/client`. That is a platform → lib → infra triangle.

- `bindings/types.ts` and `types/honoAppType.ts` hold the same types. The second is a 7-line alias that about 58 files import. `bindings/env.ts` and `lib/config/runtime-env.ts` both parse the same env.

### 1.2 The dependency direction is inverted in several places

- `lib/services/dependencies.ts:5-12` imports `features/mcp/mcp-auth` and `features/mcp/mcp-connection-store` (lib → features). Both files are Better Auth / OAuth infrastructure, not MCP tool logic (`features/mcp/mcp-auth.ts:1-17`, `mcp-connection-store.ts:74-78`, raw D1 over Better Auth tables).
- `platform/db/data-service-composition.ts:3-15` imports 13 feature repositories (platform → features). It is a composition root placed in an infra folder.
- Three files import `logError` from `app/middleware/logger.ts:198`, which goes upward:
  - `lib/http/non-critical.ts:3`
  - `features/mcp/mcp.routes.ts:5`
  - `features/dashboard/dashboard.routes.ts:19`
- `shared/errors/mapError.ts:3,134` imports `MissingStorageConfigError` from `lib/storage/presign` (shared → lib → `@aws-sdk`).
- `shared/http/route-guards.ts:2-7` imports `lib/authorization/*` and the whole `AppDependencies` type, only to `Pick<…,"resolveActor">`.
- `bindings/types.ts:1-2` is the lowest layer, yet it imports `DataService` (the 790-line god type) and `Actor`.
- Every route file imports `AppDependencies` from `lib/services/dependencies` (25 importers). As a result, every feature compiles against the whole application's dependency bag.

### 1.3 God files and god types

- `lib/services/types.ts` (790 lines) holds all 13 domains: entity types plus the `DataService` interface with about 85 methods (`:422-724`) and `PresignService` (`:727-790`).
- `features/uploads/upload.routes.ts` (878 lines). The single and multipart presign flows are written twice, once for resources and once for profiles:
  - `:143-188` duplicates `:544-591`
  - `:223-276` duplicates `:593-648`

  The "abort, remove state, settle" sequence appears three times: `upload.routes.ts:781-804`, `multipart-upload.ts:47-73` and `:191-229`.

- `features/public/public.routes.ts` (796 lines) has:
  - about 300 lines of pure mapping, content-type and grouping logic (`:84-298`, `:629-693`, `:749-790`)
  - a copy of the page-view record flow (`:695-741` vs `page-views/page-view.routes.ts:182-241`)
- `lib/storage/presign.ts` (574 lines) mixes three things:
  - pure key and limit rules (`:19-378`)
  - HMAC public-URL signing (`:399-441`)
  - the AWS S3 adapter (`:444-574`)

  Pure consumers therefore pull in `@aws-sdk`; for example, `features/uploads/upload.policy.ts` and `upload.contract.ts:3` only need `UPLOAD_LIMITS`.

- `features/users/user.routes.ts`:
  - The update handler (`:426-547`) holds about 110 lines of branching business rules.
  - The "last president" invariant is repeated three times: `:390-400`, `:469-482`, `:579-586`.
  - `registerUserRoutes` takes the whole `AppDependencies` (`:234`), even though `UserRouteDependencies` is declared at `:50-53`.

### 1.4 Business rules live inside Hono handlers and take `Context`

- `features/uploads/upload-capacity.ts` and `multipart-upload.ts` take `c: Context` plus the whole `AppDependencies`. They resolve stores themselves (`multipart-upload.ts:87,90,124`, `upload-capacity.ts:59`) and read `c.env` and `c.executionCtx` (`upload-capacity.ts:32-41,154`).
- `attachment.routes.ts:75-136` holds about 60 lines of managed-file-URL validation that read `c.env`.
- Activities and exhibitions repeat the same orchestration:
  - sanitize → "not empty" → date-range → before-read → mutate → cleanup → audit
  - the images half: `activity.routes.ts:366-577` vs `exhibition.routes.ts:352-615`
  - the "meaningful rich text" rule is factored out in activities (`:277-283`) but inlined twice in exhibitions (`:301-304`, `:361-367`)
  - the one-sided date-range check is copied three times: `activity.routes.ts:382-392`, `exhibition.routes.ts:374-386`, `generation.routes.ts:411-423`
- Pure rules are inline in handlers in:
  - `site-settings.routes.ts:145-162`
  - `graduation-snap.routes.ts:90-136`
  - `recruiting-plan.routes.ts:109-118`
  - `generation.routes.ts:210-243`
  - `page-view.routes.ts:161,208-251`

### 1.5 Dead code and pass-throughs

- Dead files:
  - `infra/db/migrations.ts` has no importers.
  - `lib/http/authz.ts` has no importers and duplicates `shared/http/route-guards.ts`.
  - `lib/http/errors.ts` is only referenced by the unused `fromHttpError` in `lib/http/response.ts:4,55`.
- Pass-throughs:
  - `lib/db/index.ts`
  - `lib/content/exhibition-rich-text.ts:6-7`, which only aliases `rich-text`
  - `types/honoAppType.ts`
  - `src/app.ts`, a one-line re-export

### 1.6 Nothing enforces the internal rule

- `tooling/check-boundaries.mjs` and `packages/eslint-config/worker.js` only check package boundaries (web ↔ api ↔ contracts).
- The `app → features → platform/shared/lib` direction in `apps/api/docs/architecture.md` has no automated guard, which is why the violations in §1.2 crept in.
- Two docs are already stale:
  - `architecture.md` lists `shared/auth/`, which does not exist.
  - `docs/permissions.md:89` cites `src/modules/attachments.ts`, which does not exist.

### 1.7 Pre-existing defects found during analysis (NOT fixed by this refactor; report only)

- The canonical-path guard for `/api/public/*` is registered inside `registerPublicRoutes` (`public.routes.ts:454-459`), and that router is mounted third. As a result, `/api/public/attachment%73` reaches the attachments handler with a 200, while `/api/public/activit%69es` gets a 404. **Consequence for this design:** do not redistribute the public handlers across features, and do not change the router mount order.
- Inconsistencies that need a product decision before any deduplication:
  - Deleting a detail image requires `activity:delete` (`activity.routes.ts:556`) but `exhibition:update` (`exhibition.routes.ts:584`).
  - The comment at `attachment.routes.ts:239` is stale, because the activity repository cascades the delete (`activity.repository.ts:374-385`).
- `features/page-views/page-view.contract.ts` has no producer/consumer assertion in `tests/contract-compatibility.types.ts`, even though web parses those shapes.

## 2. Target structure

```text
src/
  index.ts                     Worker entry (wrangler "main"; unchanged path)
  app/                         OUTERMOST: composition root + HTTP assembly
    createApp.ts               middleware order, error handling, mounts app/routes.ts
    routes.ts                  ← routes/index.ts (router grouping and order unchanged)
    dependencies.ts            ← lib/services/dependencies.ts (AppDependencies + createDefaultDependencies)
    data-service.ts            ← platform/db/data-service-composition.ts + getDbDataService from lib/db/factory.ts
                                 + `DataService` = intersection of feature repository ports
    middleware/                (logger keeps the middleware; logError moves to shared/logging)
    system/                    + health-check.ts ← lib/health/check.ts
    docs/                      + openapi.ts, descriptions.ts, enrich.ts, merge.ts, openapi-document.contract.ts
  features/<domain>/           vertical slice; CORE files + ADAPTER files
    <domain>.model.ts          CORE  entities + repository port type (moved out of lib/services/types.ts)
    <domain>.policy.ts         CORE  pure rules/invariants (only where rules exist)
    <domain>.service.ts        CORE  use cases taking plain ports; only where a handler orchestrates
    <domain>.contract.ts       ADAPTER  Zod/OpenAPI HTTP schema (public to other features)
    <domain>.routes.ts         ADAPTER  Hono: guard → read input → call core/repo → respond
    <domain>.repository.ts     ADAPTER  Drizzle queries and row mapping
    other *.ts                 ADAPTER  feature-specific infra (D1 stores, S3 presign, MCP plumbing)
  platform/                    generic infrastructure adapters; knows no feature
    db/        client.ts (drizzle + resolveD1Database + getDbClient cache), d1-client/d1-retry/d1-session, batch,
               query-chunking, row-values, legacy-schema, schema/ (path unchanged for drizzle-kit)
    storage/   r2-client.ts, r2-usage.ts, orphan-sweep.ts, removed-upload-cleanup.ts
    auth/      better-auth.ts (← lib/auth.ts), auth-cli.ts, auth-logger.ts, mcp-redirect.ts,
               session.ts, mcp-auth.ts, mcp-connection-store.ts
  shared/                      domain-free; split into KERNEL and HTTP
    errors/         AppError, errorCodes, queryError, storage-config-error.ts (MissingStorageConfigError) (KERNEL)
    authorization/  policy.ts, types.ts  ← lib/authorization          (KERNEL)
    content/        rich-text.ts         ← lib/content                (KERNEL)
    validation/     date-range.ts, url.ts ← lib/validation            (KERNEL)
    storage/        object-keys.ts (+ extractManagedObjectKeys, collectRemovedObjectKeys), public-object-signature.ts,
                    upload-cleanup.ts (readBeforeUploadCleanup) ← pure parts of lib/storage/* and lib/http/removed-upload-cleanup (KERNEL)
    logging/        logger.ts, request-log.ts (logError/enqueueLog; structural ctx type, no hono import) (KERNEL)
    observability/  sentry-*                                          (KERNEL)
    env/            bindings.ts (Bindings, AppVariables, HonoAppEnv — pure types), env.ts, runtime-env.ts (KERNEL; core still may not import it)
    http/           response, route-guards, validated-input, client-ip, background-task, non-critical,
                    public-cache, removed-upload-cleanup, http-problem, map-error  (HTTP side)
    openapi/        responses.ts ← lib/openapi/responses, common.contract, field-builders, zod (HTTP side)
  tests/                       flat, unchanged layout (only import paths change)
```

Deleted at the end: `lib/`, `infra/`, `bindings/`, `types/`, `routes/`, `src/app.ts`.

### 2.1 Layer roles

- **Core** (`features/**/*.{model,policy,service}.ts`): domain types, invariants and use cases.
  - Errors are reported with `AppError`, which is HTTP-agnostic in shape, and the existing code already uses it this way.
  - Ports are plain TS function and object types.
  - A service function's signature is `fn(ports, actor, input)`. The route builds `ports` from `(c, dependencies)`.
  - To keep the D1 session count and timing identical to today, stores are passed as zero-argument getters wherever the current code calls `dependencies.getX(c)` lazily.
- **Adapters** (all other feature files): HTTP (Hono and OpenAPI), persistence (Drizzle and raw D1) and feature-specific infrastructure. Adapters may use platform and shared.
- **Platform**: generic adapters over bindings. It contains no feature names or feature types.
- **Shared kernel**: pure, domain-free building blocks. **Shared HTTP**: Hono helpers with no domain knowledge.
- **App**: the only place that knows every feature. It wires `AppDependencies`, the `DataService` composite, routers, middleware, docs and health.

### 2.2 Ports (only at real infra boundaries; all exist today and are moved, not invented)

- `<Domain>Repository` type in each `<domain>.model.ts` holds exactly the method signatures currently in `DataService` for that domain. In `app/data-service.ts`, `DataService = AuditRepository & GenerationRepository & … & VisitorEventRepository`, and the composition function keeps its current body.
- `PresignService` moves to `features/uploads/upload.model.ts`. The S3 implementation moves to `features/uploads/r2-presign-service.ts`, an adapter specific to uploads.
- `UploadReservationStore`, `MultipartUploadStateStore` and `ViewCountStore` keep their current interfaces and move into their owning feature.
- New type, no new runtime: `ScheduleUploadCleanup = (before: readonly unknown[], after?: readonly unknown[]) => Promise<void>` in `features/uploads/upload.model.ts`. Routes bind it as `(b, a) => scheduleRemovedUploadCleanup(c, dependencies, b, a)`.
- `ResolveActor` is declared in `shared/http/route-guards.ts`. `AppDependencies` (in app) reuses it.
- Each feature's route-dependency type is declared locally from these ports, for example `ActivityRouteDependencies = ActorDependencies & { getDataService: (c: Context<HonoAppEnv>) => ActivityRepository & AuditRepository & Pick<AttachmentRepository,"listAttachments">; deleteUnreferencedUploads: … }`. `AppDependencies` is assignable to it structurally, so features never import `app/`.
- `AppVariables.dataService` becomes `unknown`. Only `app/dependencies.ts` reads it, and it narrows the value to `DataService | null` at its single read site. This removes `bindings → DataService` without changing the per-request cache.

### 2.3 Allowed-imports matrix (rows import columns; ✔ allowed, ✘ forbidden)

| from \ to           | shared kernel | shared http/openapi | platform | own feature core | own feature adapter    | other feature                                                                                        | app |
| ------------------- | ------------- | ------------------- | -------- | ---------------- | ---------------------- | ---------------------------------------------------------------------------------------------------- | --- |
| shared kernel       | ✔             | ✘                   | ✘        | ✘                | ✘                      | ✘                                                                                                    | ✘   |
| shared http/openapi | ✔             | ✔                   | ✘        | ✘                | ✘                      | ✘                                                                                                    | ✘   |
| platform            | ✔             | ✔                   | ✔        | ✘                | ✘                      | ✘                                                                                                    | ✘   |
| feature core        | ✔             | ✘                   | ✘        | ✔                | type-only `*.contract` | `*.model`, `audit/audit.service`                                                                     | ✘   |
| feature adapter     | ✔             | ✔                   | ✔        | ✔                | ✔                      | `*.contract`, `*.model`, `audit/audit.service`; `audit/audit.repository` from `*.repository.ts` only | ✘   |
| app, `index.ts`     | ✔             | ✔                   | ✔        | ✔                | ✔                      | ✔                                                                                                    | ✔   |

Packages allowed in the shared kernel: `zod`, `xss`, `@yonyoung/contracts/*`, `node:crypto`, `@sentry/cloudflare` (observability only), and `drizzle-orm/errors` (only in `queryError.ts`).

Package bans for feature core files:

- banned: `hono`, `hono/*`, `@hono/*`, `drizzle-orm*`, `better-auth*`, `@better-auth/*`, `@aws-sdk/*`, `cloudflare:workers`, `@modelcontextprotocol/*`, `@scalar/*`
- allowed: `zod`, `xss`, `@yonyoung/contracts/*`, `@sentry/cloudflare` (observability only, used by `audit.service`)

Documented exceptions:

- `shared/errors/queryError.ts` may import `drizzle-orm/errors`, because it only does an `instanceof` check.
- `app/createApp.ts` imports `features/mcp/internal-actor.ts`. App may import anything.

### 2.4 Enforcement (exact changes)

1. **`tooling/check-boundaries.mjs`** gets a new API layer pass. For every file under `apps/api/src`, excluding `src/tests/**`:
   - Resolve each relative specifier to a file: try as-is, `+.ts`, and `/index.ts`.
   - Classify both ends with `apiLayer(file)` into `kernel | http | platform | core | adapter | app`, plus feature name and basename.
   - Reject any edge the matrix above forbids, with the message `<file> violates API layer rule <from> -> <to> via <specifier>`.
   - This is path-based, so `../../` spellings cannot bypass it.
2. **ESLint**:
   - `packages/eslint-config/worker.js` additionally exports `workerBoundaryPatterns`, the array it already passes to `boundaryRule`. The existing `workerArchitectureRules` export is unchanged.
   - `apps/api/eslint.config.mjs` adds a block for `src/features/**/*.{model,policy,service}.ts` with `no-restricted-imports`, built by `boundaryRule([...workerBoundaryPatterns, ...coreBans])`, so the package patterns are not lost when a later block redeclares the rule.
   - `coreBans` lists the package groups above plus `**/platform/**`, `**/app/**`, `**/shared/http/**`, `**/shared/env/**`, `**/shared/openapi/**`, `*.routes`, `*.repository`, and `*.contract` with `allowTypeImports: true`.
   - This gives editor-time feedback; `check-boundaries` is the authority.
3. **Guard test `src/tests/route-table.snapshot.test.ts`** snapshots `createApp().routes.map(r => \`${r.method} ${r.path}\`)` in order. It locks the Hono matching and middleware order, which the sorted OpenAPI snapshot does not.

## 3. What deliberately stays as is

- **`DataService` + `getDataService(c)` stay as the single persistence entry**, now assembled in `app/`. They share one sequential D1 session per request through `c.set("dataService")`, and about 400 test usages inject `createDataServiceMock` through `createApp(partial)`. Replacing them with per-repository injection would rewrite about 20 test files without changing any dependency direction.
- **The `public` feature stays one slice.** Its pure logic moves out, but its handlers are not redistributed. Redistributing would change the router mount order and widen the canonical-path gap (§1.7).
- **Router grouping and registration order in `app/routes.ts`** do not change. They define Hono matching behaviour.
- **Activity/exhibition repository duplication** (about 220 lines) stays:
  - `d1-query-safety.test.ts` requires literal SQL, so the raw batch insert cannot be made table-generic.
  - The two features differ in permissions (§1.7).
  - Only the pure helpers are shared: `requireMeaningfulRichText`, `assertDateRangePatch`.
- **Repositories that read other features' tables** through `platform/db/schema` (users, attachments, activities) stay. The schema is shared infrastructure, and moving queries would change SQL.
- **`updatedBy` enrichment in repositories** plus the `withUpdatedByActor` overwrite in routes stays, even though it is redundant. Removing it would change the D1 query pattern.
- **The fabricated `UNIQUE` error** in `generation.repository.ts:94,124` and the string parsing in the route stay. Changing it is a behaviour-level refactor of error flow.
- **Tests stay flat in `src/tests/`**. Colocating would touch about 225 import lines and the snapshot location.
- **`platform/db/schema/` path** stays, because `drizzle.config.ts` points there.
- **`src/index.ts`** stays (wrangler `main`, `worker-configuration.d.ts:33`). Only its imports change.
- **Pure feature files with non-suffix names** keep their names; renaming only churns tests. These are `page-views/visitor-insights.ts`, `page-view-analytics.ts` and the `mcp/*` core.
- **`packages/contracts`**: no change.
  - API feature contracts redefine shapes instead of wrapping them, but drift is caught by `contract-compatibility.types.ts`.
  - The root barrels are web's primary entry.
  - About 29 unused exports are part of the public surface.
  - Nothing is non-runtime-neutral.
  - Adding the missing page-view assertions is optional and test-only.
- **Unused exports in surviving modules** (`response.ts`: `conflict`, `payloadTooLarge`, …): this refactor does not delete them. Only the three dead files in §1.5 and the two pass-throughs are removed.
- **Stricter ESLint globs** (`src/app`, `src/features`, `src/shared` → no-explicit-any / no-unsafe-*) stay. Code moved into those folders must satisfy them. Where it does not, add a narrowly scoped file override with a comment rather than changing behaviour.

## 4. Risks and guards

| Risk                                                                                                                                                                                     | Guard                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP contract drift                                                                                                                                                                      | `src/tests/openapi-contract.snapshot.test.ts` (sorted, byte-identical) + `openapi-docs*.test.ts` (descriptions text). Never edit OpenAPI description strings (they still mention `requireActor`).             |
| Route matching / middleware order change                                                                                                                                                 | NEW `route-table.snapshot.test.ts` (Task 1); `app/routes.ts` must keep router groups and order.                                                                                                               |
| `vi.mock("<old path>")` silently stops mocking after a move (`../lib/db` ×5, `../lib/auth` ×2, `../../src/app/middleware/logger`)                                                        | Every move task must `grep -rn "vi.mock(" src/tests tests` for the moved path, and update the mock in the same commit as the import. Tests fail loudly only sometimes, so this is a mandatory checklist item. |
| Coverage drop because a moved file leaves `vitest.config.ts` coverage `exclude`                                                                                                          | Each move task updates the excludes list to the new paths. Tasks that touch it run `test:coverage` (CI runs it with thresholds of 80/80/80/70).                                                               |
| Prettier: `src/lib/` and `src/tests/` are in `.prettierignore`, so code moved out of `lib/` becomes subject to `format:check`                                                            | Run `pnpm exec prettier --write <moved files>` (format-only diff). Remove the `src/lib/` ignore line when `lib/` is deleted.                                                                                  |
| ESLint strict globs newly apply to moved code                                                                                                                                            | Run `lint`. Fix by typing, not by changing logic. A file-scoped override with a comment is the fallback.                                                                                                      |
| D1 session count/timing change in uploads when stores are resolved earlier                                                                                                               | Ports are getters invoked exactly where `dependencies.getX(c)` was called. `uploads.routes.test.ts` (2,796 lines) + `upload-reservation.runtime.test.ts`.                                                     |
| Raw-SQL safety scan weakens when code moves                                                                                                                                              | `d1-query-safety.test.ts` scans all of `src/` by literal `database.prepare(\`…\`).bind(`. Keep the variable name `database` in moved raw SQL.                                                                 |
| Schema relocation alters migrations                                                                                                                                                      | `platform/db/schema` does not move; `pnpm --filter @yonyoung/api db:generate` must report no changes.                                                                                                         |
| Changed error messages/status codes during core extraction                                                                                                                               | Route tests assert messages (`*.routes.test.ts`, `app-rbac.test.ts`). Core extraction copies strings verbatim and keeps the `await` order (read → mutate → cleanup → audit).                                  |
| Better Auth constructed for real in tests after a moved mock                                                                                                                             | Same `vi.mock` checklist. `auth-session.test.ts:10` and `auth.routes.test.ts:6` must mock the new `platform/auth/better-auth` path.                                                                           |
| Runtime-only breakage (Workers pool)                                                                                                                                                     | `test:workers` after every task that moves a file imported by `tests/integration/**`. `build` (wrangler dry-run) after the app/composition and entry-touching tasks.                                          |
| Erosion after the refactor                                                                                                                                                               | `pnpm boundaries` (CI step "Check package boundaries") + ESLint core block.                                                                                                                                   |
| Comments in other apps referencing old API paths (`apps/web/proxy.ts:51`, `apps/web/server/http/fresh-public-read.ts:9`, `apps/web/tests/e2e/mock-api/upload-reservation-handlers.ts:6`) | Final docs task updates comment text only, found by grep, so it is robust to web-side moves.                                                                                                                  |
