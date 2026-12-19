# apps/api Clean Architecture — Implementation Plan

## Global Constraints

Binding decisions (from the request; do not deviate):

1. PRAGMATIC clean architecture. The dependency rule is the core: inner code (domain rules, application/use-case logic) must not import framework/infrastructure code (Hono, Drizzle, D1/R2/KV bindings, fetch clients). Ports (TS types) only at real infrastructure boundaries. NO DI container, NO interface per use case, NO presenter classes, NO pass-through layers. Fewer files is better when concerns are not mixed.
2. Pure structural change: no behavior change, no HTTP/API contract change (`src/tests/openapi-contract.snapshot.test.ts` snapshot must stay byte-identical — never run vitest with `-u`), no DB schema change (`pnpm --filter @yonyoung/api db:generate` must report no changes), no change to cache tags/semantics, no new dependencies.
3. Rules are enforced by tooling (`tooling/check-boundaries.mjs` + ESLint) so they cannot erode.
4. Untracked `magnum-store-gallery/` and `yonyoung-site/` in the main checkout are out of scope.
5. Do not change deployment config (`wrangler.jsonc` bindings/entrypoints/`main`, nixpacks, CI workflows) except a moved path that must be updated.

Repository facts and invariants (apps/api):

- Work in `/Users/jhyunwoo/workspace/yonyoung-refactor` on the current branch (`refactor/clean-architecture`). Commit once at the end of each task; do not push; do not touch `apps/web/**` or `packages/contracts/**` (exception: Task 18 may edit comment text in apps/web).
- All paths below are relative to `apps/api/src/` unless they start with `apps/`, `packages/`, `tooling/`.
- Keep every exported symbol name unchanged when moving a module (only its path changes) unless the task says otherwise. Copy error messages, log event names, and status codes verbatim. Preserve the order of awaited calls in every handler.
- Router grouping and registration order in `routes/index.ts` (later `app/routes.ts`) and middleware order in `app/createApp.ts` must not change. Do not move public handlers out of `features/public/` (pre-existing canonical-path guard depends on mount order).
- Never edit OpenAPI description/summary strings (`lib/openapi/descriptions.ts` text, `createRoute` descriptions). They are snapshot/test asserted.
- Keep `src/index.ts` path (wrangler `main`, `worker-configuration.d.ts`), `src/platform/db/schema/` path (`drizzle.config.ts`), `src/tests/` flat layout and `src/tests/__snapshots__/` location.
- Raw D1 SQL must keep the literal form `database.prepare(\`…\`).bind(`scanned by`src/tests/d1-query-safety.test.ts`; keep the variable name `database` when moving such code.
- Per-request D1 session behavior must not change: `getDataService(c)` caches on `c.set("dataService")`; every other `dependencies.getX(c)` call creates a session — do not add, remove, or reorder those calls (when extracting logic, pass zero-arg getters such as `() => dependencies.getUploadReservationStore(c)` and call them where the old code called `getX(c)`).

Spec: `docs/superpowers/specs/2026-12-19-clean-architecture-api-design.md`. In a fresh checkout run typecheck before lint (web ESLint needs `.next/types` from `next typegen`; root `pnpm lint` covers web too).

Standard move procedure (applies to every task that moves files):

- Use `git mv` for moves so history follows.
- Update all importers: `grep -rn "<old/path/without/ext>" apps/api/src apps/api/tests apps/api/scripts` (relative specifiers differ per file; also grep the basename).
- `vi.mock` checklist: `grep -rn "vi.mock(\|vi.doMock(" apps/api/src/tests apps/api/tests` — any mock of a moved module must point to the new path in the same commit (known: `../lib/db` ×5, `../lib/auth` ×2, `../../src/app/middleware/logger` ×1). A stale mock path silently stops mocking.
- Update `apps/api/vitest.config.ts` coverage `exclude` entries whose files moved (same files, new paths).
- `src/lib/` and `src/tests/` are in `apps/api/.prettierignore`; code moved out of `lib/` becomes subject to `format:check`: run `pnpm --filter @yonyoung/api exec prettier --write <moved/new files>` (formatting-only changes are fine).
- ESLint applies stricter rules (`no-explicit-any`, `no-unsafe-*`) to `src/app`, `src/features`, `src/shared`. If moved code fails them, fix with types only; if not possible without logic change, add a file-scoped override block in `apps/api/eslint.config.mjs` with a one-line comment.
- Doc/comment references to moved paths are updated only in Task 18.

Standard verification (V) — all must pass before committing:

```
pnpm --filter @yonyoung/api typecheck
pnpm --filter @yonyoung/api lint
pnpm --filter @yonyoung/api test:unit
pnpm --filter @yonyoung/api format:check
pnpm boundaries
```

Extra checks are listed per task. `test:workers` = `pnpm --filter @yonyoung/api test:workers`; `coverage` = `pnpm --filter @yonyoung/api test:coverage`; `build` = `pnpm --filter @yonyoung/api build`; `dbgen` = run `pnpm --filter @yonyoung/api db:generate` and confirm it reports no schema changes and creates no file under `apps/api/drizzle/` (if it needs Cloudflare credentials, set dummy `CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_DATABASE_ID`/`CLOUDFLARE_D1_TOKEN`; generate does not contact the DB). If a check fails for a reason unrelated to the task and also fails on the parent commit, say so in the final answer instead of "fixing" it.

Target layout (for orientation; each task says exactly what to do):

```
src/index.ts  app/{createApp,routes,dependencies,data-service}.ts app/{middleware,system,docs}/
features/<d>/{<d>.model,<d>.policy,<d>.service}.ts (CORE) + <d>.{contract,routes,repository}.ts and other files (ADAPTERS)
platform/{db,storage,auth}/   shared/{errors,authorization,content,validation,storage,logging,observability,env}/ (KERNEL)
shared/{http,openapi}/ (HTTP helpers)
```

---

### Task 1: Route-table guard test

Goal: Lock Hono route/middleware registration order (the OpenAPI snapshot sorts operations, so it cannot detect reordering) before any file moves.

Files:

- Create `src/tests/route-table.snapshot.test.ts`:
  - `import { createApp } from "../app";`
  - one test: `expect(createApp().routes.map((r) => \`${r.method} ${r.path}\`)).toMatchSnapshot();`
  - one test asserting the list is non-empty.
- Run vitest once to write `src/tests/__snapshots__/route-table.snapshot.test.ts.snap` and commit it.

Must not change: any source file.

Verify: V. Run `test:unit` twice; the second run must pass with no snapshot writes.

Commit: `test(api): 라우트 등록 순서를 스냅샷으로 고정하기`

### Task 2: Remove dead files and pass-through aliases

Goal: Delete code with no consumers and two alias modules so later moves carry less.

Files:

1. `git rm src/infra/db/migrations.ts` (no importers).
2. `git rm src/lib/http/authz.ts` (no importers).
3. `git rm src/lib/http/errors.ts`, and delete `fromHttpError` plus its `HttpError` import from `src/lib/http/response.ts`.
   - First confirm with grep that `fromHttpError` and `HttpError` have no other users.
   - Do not delete other unused exports.
4. Delete `src/lib/content/exhibition-rich-text.ts`.
   - Replace `sanitizeExhibitionRichText` with `sanitizeRichTextHtml`.
   - Replace `hasMeaningfulExhibitionRichText` with `hasMeaningfulRichTextHtml`, both from `lib/content/rich-text`.
   - Update every importer: `features/exhibitions/exhibition.routes.ts`, `features/public/public.routes.ts`, and the test that imports it (`grep -rn exhibition-rich-text apps/api`).
   - First open the file and confirm that both are plain aliases. If either adds behavior, keep the file and say so instead.

Must not change: behavior; snapshot; descriptions text (it mentions `requireActor`, which is fine).

Verify: V.

Commit: `refactor(api): 쓰이지 않는 파일과 별칭 모듈 지우기`

### Task 3: Consolidate env/binding types into `shared/env`

Goal: One home for runtime env types and parsing, so the lowest layer stops importing `DataService`.

Files (use `git mv`):

- Move `src/bindings/types.ts` to `src/shared/env/bindings.ts`.
  - Also export `type AppBindings = Bindings` there for existing users.
  - Change `AppVariables.dataService` type from `DataService | null` to `unknown`, and remove the `DataService` import.
  - In `src/lib/services/dependencies.ts`, narrow at the single read site: `const cached = c.get("dataService") as DataService | null;`.
  - Keep the `Actor` import, pointing at its current path.
- Move `src/bindings/env.ts` to `src/shared/env/env.ts`.
- Move `src/lib/config/runtime-env.ts` to `src/shared/env/runtime-env.ts`.
- Delete `src/types/honoAppType.ts`. In every importer (about 58 files including tests):
  - Replace `import type HonoAppType from "<rel>/types/honoAppType";` with `import type { HonoAppEnv } from "<rel>/shared/env/bindings";`.
  - Rename the identifier `HonoAppType` to `HonoAppEnv` in that file.
  - Replace imports of `AppBindings` from honoAppType with `AppBindings` from `shared/env/bindings`.
- Remove the now-empty `src/bindings/`, `src/types/`, `src/lib/config/`.

Must not change: the runtime value of anything; `requestId.ts` still does `c.set("dataService", null)`.

Verify: V; `test:workers`.

Commit: `refactor(api): 환경 바인딩 타입과 env 파싱을 shared/env로 모으기`

### Task 4: Consolidate the database adapter into `platform/db`

Goal: One DB infrastructure home; remove the `lib/db` pass-through and the `infra/` folder.

Files:

1. `git mv src/infra/db/client.ts src/platform/db/client.ts`.
   - Exports stay: `resolveD1Database`, `createDb`, `DbClient`, `createDbFromEnv`.
2. Delete `src/lib/db/index.ts` (the default-export `createDB` wrapper). Rewrite every importer, about 19 source files and 2 integration tests:
   - `import createDB from ".../lib/db"` → `import { createDb } from ".../platform/db/client"`, with the call renamed.
   - `import type createDB from ".../lib/db"` with `ReturnType<typeof createDB>` → `import type { DbClient } from ".../platform/db/client"`.
   - Update the 5 `vi.mock("../lib/db", …)` calls in `src/tests` (`db-service.*`, `db-factory`, `auth-public-url-validation`) so they mock `../platform/db/client` and provide `createDb` instead of `default`.
   - Read each mock before changing it.
3. `git mv src/lib/db/d1-client.ts src/lib/db/d1-retry.ts src/lib/db/d1-session.ts` into `src/platform/db/`.
4. `src/lib/db/factory.ts` stays for now; Task 9 splits it. Update its imports.
5. `git mv src/infra/r2/client.ts src/platform/storage/r2-client.ts`. Remove the empty `src/infra/`, and `src/lib/db/` once only `factory.ts` remains.
6. Fix `src/platform/db/batch.ts:2` to use `DbClient`.

Must not change: the drizzle `schema` import; WeakMap caching in `factory.ts`.

Verify: V; `test:workers`; `dbgen`.

Commit: `refactor(api): DB 어댑터를 platform/db로 모으고 lib/db 별칭을 지우기`

### Task 5: Split storage into `shared/storage` rules and `platform/storage` adapters

Goal: Pure upload key/limit/signing rules stop dragging in `@aws-sdk`. Generic R2 adapters live in `platform/storage`. The uploads-specific S3 presign adapter moves to its feature.

Files: open `src/lib/storage/presign.ts` and split it by symbol.

1. New `src/shared/storage/object-keys.ts` gets the pure upload and key rules:
   - re-export of `ALLOWED_ATTACHMENT_CONTENT_TYPES`, `ALLOWED_IMAGE_CONTENT_TYPES`
   - `UPLOAD_LIMITS`, `MANAGED_UPLOAD_RESOURCE_PATHS`, `MANAGED_UPLOAD_SLOTS`, `ManagedUploadResourcePath`, `ManagedUploadSlot`, `PRESIGNED_URL_EXPIRES_IN_SECONDS`
   - `parseManagedObjectKey`, `buildUploadObjectKeyPrefix`, `isUploadObjectKeyPrefixOwnedBy`
   - every private helper they need
   - from `src/lib/storage/orphan-sweep.ts` the pure `extractManagedObjectKeys` (:69), and from `src/lib/storage/removed-upload-cleanup.ts` the pure `collectRemovedObjectKeys` with its private `collectKeys`; their old modules import them back (keeps `shared/http/removed-upload-cleanup` from importing `platform`)
2. New `src/shared/storage/public-object-signature.ts` gets:
   - `resolvePublicObjectSigningSecret(s)`, `resolvePublicObjectBaseOrigin`
   - `buildSignedPublicObjectUrl`, `verifySignedPublicObjectSignature`
   - their helpers (the env parameter type comes from `shared/env/bindings`)
3. New `src/shared/errors/storage-config-error.ts` gets `MissingStorageConfigError`, unchanged. `shared/errors/mapError.ts` and `features/uploads/upload.routes.ts` import it from there.
4. `git mv src/lib/storage/presign.ts src/features/uploads/r2-presign-service.ts`. What remains in it:
   - `createR2PresignService`
   - `isNoSuchMultipartUploadError`
   - S3 client code
   - anything else not listed above

   It imports the moved symbols from the new modules. `PresignService` stays imported from `lib/services/types` for now.

5. `git mv` into `src/platform/storage/`:
   - `src/lib/storage/usage.ts` → `r2-usage.ts`
   - `src/lib/storage/orphan-sweep.ts` → `orphan-sweep.ts`
   - `src/lib/storage/removed-upload-cleanup.ts` → `removed-upload-cleanup.ts`
6. Update all importers to the exact module that now exports each symbol:
   - features: uploads, attachments, public, dashboard
   - lib/health, lib/services, lib/uploads, `index.ts`
   - tests

   Before moving, check with grep that no `shared/storage` file imports `@aws-sdk`, hono or drizzle. Remove `src/lib/storage/`.

Must not change: function bodies; HMAC behavior; error class identity (one class, one module).

Verify: V; `test:workers`.

Commit: `refactor(api): 저장소 규칙과 R2 어댑터를 shared/storage·platform/storage로 나누기`

### Task 6: Move auth infrastructure into `platform/auth`

Goal: Better Auth configuration, session adapter and MCP OAuth adapters live together in platform. This removes the `lib → features/mcp` reverse import.

Files (`git mv`):

- `src/lib/auth.ts` → `src/platform/auth/better-auth.ts`
- `src/lib/auth-cli.ts` → `src/platform/auth/auth-cli.ts`
- `src/lib/auth/auth-logger.ts`, `src/lib/auth/mcp-redirect.ts`, `src/lib/auth/session.ts` → `src/platform/auth/`
- `src/features/mcp/mcp-auth.ts`, `src/features/mcp/mcp-connection-store.ts` → `src/platform/auth/`

Update:

- all importers: cors, csrf, `features/auth`, `features/mcp/mcp.routes.ts`, `lib/services/dependencies.ts`, tests and integration tests
- `vi.mock("../lib/auth")` in `src/tests/auth-session.test.ts` and `src/tests/auth.routes.test.ts`, which should become the new path
- coverage excludes for `src/lib/auth.ts`, `src/lib/auth-cli.ts`, `src/lib/auth/session.ts`
- the auth-cli path in `apps/api/package.json` scripts or Better Auth config, if one exists (grep `auth-cli`)

`platform/auth/*` must not import `features/**`. If a moved file does, report it and stop.

Must not change: the Better Auth options object; WeakMap cache; cookie and domain logic.

Verify: V; `test:workers`; `coverage`.

Commit: `refactor(api): 인증 인프라를 platform/auth로 옮겨 lib→features 역참조를 없애기`

### Task 7: Move domain-free helpers into `shared/`

Goal: `shared` becomes the single home for domain-free kernel and HTTP helpers, and no longer imports `lib/` or `app/`.

Files (`git mv`, update importers):

1. `src/lib/authorization/{policy,types}.ts` → `src/shared/authorization/`.
2. `src/lib/content/rich-text.ts` → `src/shared/content/rich-text.ts`.
3. `src/lib/validation/date-range.ts` and `url.ts` → `src/shared/validation/`.
4. `src/lib/http/{response,client-ip,background-task,non-critical,public-cache,removed-upload-cleanup}.ts` → `src/shared/http/`.
5. `src/shared/errors/httpProblem.ts` → `src/shared/http/http-problem.ts`, and `src/shared/errors/mapError.ts` → `src/shared/http/map-error.ts`.
6. `src/lib/openapi/responses.ts` → `src/shared/openapi/responses.ts`.
7. Move `logError` plus the private helpers it needs (`enqueueLog`, `readRequestId`, the `WaitUntilContext` type) from `src/app/middleware/logger.ts` to a new `src/shared/logging/request-log.ts`.
   - The middleware imports them back.
   - Repoint `features/dashboard/dashboard.routes.ts`, `features/mcp/mcp.routes.ts` and `shared/http/non-critical.ts` to the new module.
   - Update `vi.mock("../../src/app/middleware/logger", …)` in `tests/unit/sentry-error-handler.unit.test.ts`: the mock must still intercept the `logError` that `errorHandler.ts` uses.
   - Read the test and `errorHandler.ts` before choosing the path.
8. `src/shared/http/route-guards.ts` declares `export type ResolveActor = (c: Context<HonoAppEnv>) => Promise<Actor | null> | Actor | null;` and `export type ActorDependencies = { resolveActor: ResolveActor };`, and stops importing `lib/services/dependencies`.
   - `lib/services/dependencies.ts` imports `ResolveActor` from route-guards instead of declaring it.
9. Move the pure `readBeforeUploadCleanup` from `src/shared/http/removed-upload-cleanup.ts` to a new `src/shared/storage/upload-cleanup.ts`, so core services can use it, and update its importers. `scheduleRemovedUploadCleanup` stays in `shared/http` and imports `collectRemovedObjectKeys` from `shared/storage/object-keys`. Also, `src/shared/http/removed-upload-cleanup.ts` declares the dependency slice it needs locally, as `{ deleteUnreferencedUploads: (c: Context<HonoAppEnv>, keys: readonly string[]) => Promise<void> }`, instead of importing `AppDependencies`.

Result: `grep -rn "lib/\|app/" src/shared` returns nothing. Format the moved files with prettier and fix lint as the procedure says.

Must not change: function bodies, except removing the moved `logError` from `logger.ts`.

Verify: V; `test:workers`; `coverage`.

Commit: `refactor(api): 도메인 없는 공용 코드를 shared로 모으기`

### Task 8: Move feature-owned `lib` modules into their features

Goal: Code that belongs to one feature lives in that feature.

Files (`git mv`, update importers including tests and `lib/services/*`, `lib/health/check.ts`):

- `src/lib/uploads/multipart-state.ts` → `src/features/uploads/multipart-state.ts`
- `src/lib/uploads/upload-reservation.ts` → `src/features/uploads/upload-reservation.ts`
- `src/lib/views/page-view-target.ts` → `src/features/page-views/page-view-target.ts`
- `src/lib/views/view-counts.ts` → `src/features/page-views/view-counts.ts`
- `src/lib/audit.ts` → `src/features/audit/audit.service.ts`. Exports stay the same:
  - `recordAuditLog`, `readChangedFields`, `withUpdatedByActor`
  - `SITE_SETTINGS_AUDIT_RESOURCE_ID`, `GRADUATION_SNAP_AUDIT_RESOURCE_ID`
- `src/lib/validation/request.ts` → `src/features/users/user-request.ts` (only `user.routes.ts` uses it). Update the coverage exclude.

Remove the empty `src/lib/uploads`, `src/lib/views` and `src/lib/validation`.

Must not change: behavior. `recordAuditLog` keeps its Sentry call.

Verify: V; `test:workers`; `coverage`.

Commit: `refactor(api): 한 feature만 쓰는 lib 모듈을 그 feature로 옮기기`

### Task 9: Split `DataService` god type into per-feature models

Goal: Each feature owns its entity types and repository port. `DataService` becomes an intersection that the composition root assembles.

Files:

1. For each domain, create `src/features/<d>/<d>.model.ts` holding the entity and input types and a repository port type. Move them verbatim from `src/lib/services/types.ts`. Ownership:
   - `generations/generation.model.ts`: `GenerationEntity`; `GenerationRepository` (listGenerations … deleteGeneration)
   - `audit/audit.model.ts`: `AuditResourceType`, `AuditAction`, `AuditActorEntity`, `AuditLogEntity`; `AuditRepository` (createAuditLog, listAuditLogs, getLatestAuditActor, listLatestAuditActors)
   - `activities/activity.model.ts`: `ImageDimensionsInput`, `ActivityImageEntity`, `ActivityEntity`; `ActivityRepository` (11 methods). Exhibitions import `ImageDimensionsInput` from here.
   - `exhibitions/exhibition.model.ts`: `ExhibitionImageEntity`, `ExhibitionEntity`; `ExhibitionRepository` (11 methods)
   - `linktree/linktree.model.ts`: `LinktreeEntity`, `LinktreeItemEntity`; `LinktreeRepository` (8)
   - `attachments/attachment.model.ts`: `AttachmentScope`, `AttachmentEntity`, `CreateAttachmentInput`; `AttachmentRepository` (5)
   - `site-settings/site-settings.model.ts`: `SiteSettingsEntity`; `SiteSettingsRepository` (2)
   - `recruiting-plan/recruiting-plan.model.ts`: `RecruitingPlanEntity`; `RecruitingPlanRepository` (2)
   - `graduation-snap/graduation-snap.model.ts`: `GraduationSnapEntity`, `GraduationSnapUpdate`; `GraduationSnapRepository` (2)
   - `users/user.model.ts`: `UserEntity`, `UserResourceHistory*`; `UserRepository` (10, including `deleteUser`)
   - `dashboard/dashboard.model.ts`: `AdminDashboardStatsEntity`; `DashboardReadRepository` (getAdminDashboardStats)
   - `page-views/page-view.model.ts`: all page-view, analytics and visitor-insight types; `PageViewRepository` (isActiveViewResource, getTodayPageViewTotal, recordPageView, recordPageViewEntry, getPageViewStats, getDashboardPageViewStats, getPageViewAnalytics); `VisitorEventRepository` (recordAnalyticsEvent, recordEngagement, getVisitorInsights)
   - `uploads/upload.model.ts`: `PresignService`, plus a new `export type ScheduleUploadCleanup = (before: readonly unknown[], after?: readonly unknown[]) => Promise<void>;` (mirrors `scheduleRemovedUploadCleanup(c, deps, before, after = [])`). It is unused until Task 12; mark it with a one-line comment.

   Each `create<X>Repository` gets the explicit return type of its port, e.g. `(db: DbClient): ActivityRepository`. If a repository returns extra members that `DataService` does not list, keep them and use `ActivityRepository & { … }`, or say so.
   - Port method names are the `DataService` keys, not the repository's internal names. Example: `data-service-composition.ts` maps the audit repository's `recordAuditLog` to `createAuditLog`, so `AuditRepository` declares `createAuditLog`. Where names differ like this, leave that repository's return type inferred; the composition keeps its mapping and is checked against the port.

2. Create `src/app/data-service.ts`:
   - `export type DataService = AuditRepository & GenerationRepository & ActivityRepository & ExhibitionRepository & LinktreeRepository & AttachmentRepository & SiteSettingsRepository & RecruitingPlanRepository & GraduationSnapRepository & UserRepository & DashboardReadRepository & PageViewRepository & VisitorEventRepository;`
   - Move in the body of `src/platform/db/data-service-composition.ts` (`createDbDataService`) and the `getDbDataService` half of `src/lib/db/factory.ts` (`getDbDataService` + its `dataServiceCache` WeakMap) unchanged. Move the other half (`getDbClient` + `drizzleClientCache`) unchanged into `src/platform/db/client.ts`, because `platform/auth/session.ts` uses it and platform must not import `app/`. `src/tests/db-factory.test.ts` imports each function from its new module; check its `vi.mock`s.
   - `git rm` both old files. Update importers, tests (7 test imports of data-service-composition and 2 of factory, plus their `vi.mock`s) and the coverage exclude.
3. Delete `src/lib/services/types.ts`. Repoint every importer to the owning model. `test-helpers.ts` imports `DataService` from `../app/data-service`.
   - `graduation-snap.repository.ts` changes `DataService["updateGraduationSnap"]` to `GraduationSnapRepository["updateGraduationSnap"]`.
   - `features/audit/audit.service.ts` changes its `dataService: DataService` parameter to `Pick<AuditRepository, "createAuditLog">`.

Must not change: any method signature or entity field; composition mapping; caching. `lib/services/dependencies.ts` stays in place for now, importing `DataService` from `app/data-service`.

Verify: V; `test:workers`; `coverage`.

Commit: `refactor(api): DataService 타입을 feature별 model과 repository 포트로 나누기`

### Task 10: Move composition into `app/` and give features their own dependency types

Goal: `app/` is the only module that knows all features. Features declare what they need and never import `app/` or a global dependency bag. `lib/` and `routes/` disappear.

Files:

1. `git mv src/lib/services/dependencies.ts src/app/dependencies.ts`. `AppDependencies` and `createDefaultDependencies` keep their bodies.
2. `git mv src/routes/index.ts src/app/routes.ts`. `createApp.ts` imports `./routes`. Do not change router groups or order.
3. `git mv src/lib/health/check.ts src/app/system/health-check.ts`.
4. `git mv src/lib/openapi/{descriptions,enrich,merge}.ts src/app/docs/`, `git mv src/app/openapi.ts src/app/docs/openapi.ts`, and `git mv src/shared/openapi/openapi-document.contract.ts src/app/docs/`.
5. Delete `src/app.ts`.
   - `src/index.ts` and the 7 tests that import `"../app"` now import `createApp` from `app/createApp`.
   - Remove the `src/app.ts` coverage exclude, and update the excludes for `dependencies` and `openapi/*`.
6. In every `features/**/*.routes.ts` (and `features/uploads/{upload-capacity,multipart-upload}.ts`, `features/mcp/*`) that imports `AppDependencies`:
   - Replace `Pick<AppDependencies, …>` with a locally declared type built only from:
     - `ActorDependencies` / `ResolveActor` (`shared/http/route-guards`)
     - `Context<HonoAppEnv>`
     - model ports, e.g. `getDataService: (c: Context<HonoAppEnv>) => ActivityRepository & AuditRepository & Pick<AttachmentRepository, "listAttachments">`
     - and, for the other members (`getPresignService`, `getUploadReservationStore`, `getMultipartUploadStateStore`, `getViewCountStore`, `allowPageViewWrite`, `readR2TotalUsageBytes`, `findUploadedObjectSize`, `deleteUnreferencedUploads`, `authenticateMcpRequest`, `loadActorByUserId`, `getMcpConnectionStore`, `verifyOAuthConsentQuery`, `getAuthOpenApiSchema`, `isDocsEnabled`), their exact current signatures copied from `AppDependencies`, with types imported from the owning feature or `platform` module.
   - The `getDataService` intersection must list exactly the repositories whose methods the file calls.
   - `features/users/user.routes.ts`: `registerUserRoutes` must take `UserRouteDependencies` (currently declared but unused) instead of `AppDependencies`.
   - `AppDependencies` in `app/dependencies.ts` must stay structurally assignable to every feature type. `app/routes.ts` passes the same object as today.
7. Delete the now-empty `src/lib/` and `src/routes/`. Remove `src/lib/` from `apps/api/.prettierignore` (keep the `src/tests/` line).

Result: `grep -rn "\.\./app/\|/app/" src/features src/platform src/shared` and `grep -rn "lib/" src --include=*.ts` both return nothing.

Must not change: composition behavior; `withInternalActorResolution` wrapping order in `createApp`.

Verify: V; `test:workers`; `coverage`; `build`.

Commit: `refactor(api): 조립 코드를 app으로 모으고 feature가 자기 의존 타입을 선언하게 하기`

### Task 11: Enforce the layer rules

Goal: Make the dependency rule machine-checked, before the core-extraction tasks, so they are checked too.

Layer classification for files under `apps/api/src`, excluding `src/tests/**`:

- `app`: `app/**` and `index.ts`
- `platform`: `platform/**`
- `http`: `shared/http/**` and `shared/openapi/**`
- `kernel`: any other `shared/**`
- `core`: `features/<f>/*.{model,policy,service}.ts`
- `adapter`: any other `features/<f>/**`

Rules (an import edge `from → to`, resolved to a file):

- kernel → only kernel.
- http → kernel, http.
- platform → kernel, http, platform.
- core →
  - kernel, except `shared/env/**`
  - same-feature core
  - same-feature `*.contract.ts`, type-only
  - other features' `*.model.ts`
  - `features/audit/audit.service.ts`
- adapter →
  - kernel, http, platform
  - anything in the same feature
  - other features' `*.contract.ts`, `*.model.ts` and `features/audit/audit.service.ts`
  - `features/audit/audit.repository.ts`, only when the importer is `*.repository.ts`
- app → anything.
- Nothing outside `app` imports `app/**`.

Files:

1. `tooling/check-boundaries.mjs`: add the API layer pass that implements the rules above.
   - Resolve relative specifiers by trying `p`, `p.ts`, `p` with `.js`→`.ts`, and `p/index.ts`.
   - Detect type-only imports with `/^\s*import\s+type\b/` on the matching statement.
   - Error format: `<file> violates API layer rule <from> -> <to> via <specifier>`.
   - Keep existing checks untouched.
   - Add an allowlist constant containing exactly `src/app/createApp.ts → src/features/mcp/internal-actor.ts` (already legal as app) and nothing else. If real violations remain, fix them by moving code per the target layout, not by allowlisting. If a fix is non-trivial, stop and report the edges.
2. `packages/eslint-config/worker.js`: export the existing patterns array as `workerBoundaryPatterns`, and build `workerArchitectureRules` from it. The exported value stays unchanged.
3. `apps/api/eslint.config.mjs`: add a block for `files: ["src/features/**/*.model.ts", "src/features/**/*.policy.ts", "src/features/**/*.service.ts"]` with `boundaryRule([...workerBoundaryPatterns, ...coreBans])` (`boundaryRule` from `@yonyoung/eslint-config/base`).
   - `coreBans` groups:
     - `["hono", "hono/*", "@hono/*"]`
     - `["drizzle-orm", "drizzle-orm/*"]`
     - `["better-auth", "better-auth/*", "@better-auth/*"]`
     - `["@aws-sdk/*"]`
     - `["cloudflare:workers"]`
     - `["@modelcontextprotocol/*"]`
     - `["@scalar/*"]`
     - `["**/platform/**", "**/app/**", "**/shared/http/**", "**/shared/openapi/**", "**/shared/env/**"]`
     - `["*.routes", "**/*.routes", "*.repository", "**/*.repository"]`
     - `{ group: ["*.contract", "**/*.contract"], allowTypeImports: true }`
   - Each group has a message naming the rule.
   - Check that the API ESLint can resolve `@yonyoung/eslint-config/base` (the package exports it). Do not add dependencies.
4. Prove the guard works: temporarily add `import "hono";` to a `*.model.ts` and a `../../app/dependencies` import to a route file. Both `lint` and `pnpm boundaries` must fail. Revert both, and do not commit them.

Verify: V; `pnpm --filter @yonyoung/eslint-config lint`.

Commit: `build(api): API 계층 의존 규칙을 boundaries 검사와 ESLint로 강제하기`

### Task 12: Users — policy and service

Goal: Move the user-management rules and orchestration out of `user.routes.ts` into Hono-free core.

Files:

1. New `src/features/users/user.policy.ts`. Pure functions moved from `user.routes.ts`:
   - `canReadAllUsers`, `sanitizeUserUrlFields`, `canManageTargetUser`, `readUserUploadValues`
   - new `assertPresidentRemains(input: { presidentCount: number; demotedOrRemovedPresidentCount: number }): void`, which throws the exact current `AppError` from the three copies at `:390-400`, `:469-482` and `:579-586`
     - First read all three. If their messages or conditions differ, keep one function per variant instead.
   - the actor and target generation-set helpers (`:244-247`, `:300-312`)
2. New `src/features/users/user.service.ts` exports:
   - `listVisibleUsers(ports, actor)`
   - `getVisibleUser(ports, actor, id)`
   - `bulkUpdateRole(ports, actor, input)`
   - `updateUserAsAdmin(ports, actor, id, input)`
   - `updateOwnProfile(ports, actor, id, input)`
   - `deleteUser(ports, actor, id)`

   Types:
   - `type UserServicePorts = { data: UserRepository & AuditRepository; scheduleUploadCleanup: ScheduleUploadCleanup }`
     - Use `Pick<…>` of exactly the methods called.
     - `ScheduleUploadCleanup` comes from `../uploads/upload.model`.
   - Each function body is the handler's current logic minus HTTP. Same call order, same `AppError`s, and `recordAuditLog` from `../audit/audit.service`.

3. `user.routes.ts` keeps:
   - route definitions
   - `requireAuthenticatedActor`
   - `readValidated` / `parseBody` (the role-dependent body re-parse stays in the route and passes the parsed body in)
   - building `ports = { data: dependencies.getDataService(c), scheduleUploadCleanup: (b, a) => scheduleRemovedUploadCleanup(c, dependencies, b, a) }` at the point where the current code first calls `getDataService(c)`
   - `ok`/`noContent`

   `readBeforeUploadCleanup` comes from `shared/storage/upload-cleanup` (kernel, allowed in core).

Must not change: responses, messages, audit fields, or the cleanup trigger conditions.

Verify: V; extra `pnpm --filter @yonyoung/api exec vitest run src/tests/users.routes.additional.test.ts src/tests/app-rbac.test.ts`.

Commit: `refactor(api): 회원 관리 규칙과 유스케이스를 user.policy·user.service로 분리하기`

### Task 13: Activities and exhibitions — services and shared content helpers

Goal: Move create, update, delete and image orchestration out of both route files, and remove the copied helper logic.

Files:

1. In `src/shared/content/rich-text.ts`, add `requireMeaningfulRichText(html: string, message: string): string`.
   - It sanitizes with `sanitizeRichTextHtml`, throws `AppError.badRequest(message)` when `!hasMeaningfulRichTextHtml`, and returns the sanitized value.
   - Use it where activities (`requireMeaningfulDescription`) and exhibitions (two inline copies) implement it, but only if each call site's sanitize→check order and message match exactly. Otherwise leave that site.
2. In `src/shared/validation/date-range.ts`, add `assertDateRangePatch(patch, loadStored: () => Promise<{ startDate: Date; endDate: Date } | null>, …)`, which captures the copied one-sided-patch flow in `activity.routes.ts:382-392`, `exhibition.routes.ts:374-386` and `generation.routes.ts:411-423`.
   - Read all three first. Its parameters must reproduce each site's messages and 404 behavior.
   - If the three differ in more than data, skip this item and state why.
3. New `src/features/activities/activity.service.ts` and `src/features/exhibitions/exhibition.service.ts`. Each exports:
   - `create<X>(ports, actor, input)`, `update<X>(ports, actor, id, patch)`, `delete<X>(ports, actor, id)`
   - `add<X>Image(s)`, `update<X>Image(s)`, `delete<X>Image`

   Rules:
   - `ports = { data: Pick<…>, scheduleUploadCleanup }`.
   - Permission checks stay where they are today: `assertPermission` in the route, before the service call. The detail-image delete keeps `activity:delete` vs `exhibition:update` exactly as now.
   - The routes keep `readValidated`, the guard, `withUpdatedByActor` (if it is applied in the route today) and the response.
   - Move `readActivityUploadValues`, `sanitizeActivityDescriptionField` and `recordDetailImageAudit` (and the exhibition equivalents) into the service or into a `<x>.policy.ts` if they are pure and used by routes too.
   - Do not merge the two features into one generic module.

Must not change: the audit `changedFields` values, the cleanup inputs, the `getDataService(c)` call count (exhibitions calls it twice in create, which is harmless because it is cached, but keep the count), or the list/get handlers (already thin; leave them).

Verify: V; extra `vitest run src/tests/activities.routes.test.ts src/tests/exhibitions.routes.test.ts src/tests/generations.routes.test.ts src/tests/rich-text.test.ts`.

Commit: `refactor(api): 활동·전시 유스케이스를 service로 분리하고 중복 검증 규칙을 합치기`

### Task 14: Attachments — policy and service

Goal: Move attachment scope rules and managed-file-URL validation out of the route, and keep `c.env` out of the rules.

Files:

1. New `src/features/attachments/attachment.policy.ts`:
   - the scope→resource maps (`attachment.routes.ts:56-64`) and `canManageScope`
   - the scope/resourceId rule (`:265-269`)
   - the pure part of `isValidManagedFileUrl` (key parse, slot and actor rules)
2. New `src/features/attachments/attachment.service.ts`:
   - `createAttachment(ports, actor, input)`, `updateAttachment(ports, actor, id, patch)`, `deleteAttachment(ports, actor, id)`, `listPublicAttachments(ports, query)`
   - `ports = { data: Pick<AttachmentRepository & ActivityRepository & AuditRepository, …>; verifyManagedFileUrl: (url: string, ctx: { actorId: string; … }) => Promise<boolean>; scheduleUploadCleanup }`
   - Shape `verifyManagedFileUrl`'s parameters after reading `:75-136`.
3. `attachment.routes.ts` builds `verifyManagedFileUrl` from `c.env`, using `shared/storage/public-object-signature` and `object-keys`, with the same secrets and origin resolution as today.
   - `respondWithPublicCache` stays in the route.
   - `Object.keys(body).sort()` for audit fields stays as is (do not switch to `readChangedFields`).

Must not change: public cache wrapping or keys; verification semantics; error messages.

Verify: V; extra `vitest run src/tests/attachments.routes.test.ts src/tests/public-cache.test.ts`.

Commit: `refactor(api): 첨부 파일 규칙과 유스케이스를 policy·service로 분리하기`

### Task 15: Uploads — split the 878-line routes and remove `Context` from upload logic

Goal: `upload.routes.ts` contains only HTTP. Upload use cases take plain ports, and the duplicated resource/profile and abort/settle flows collapse into one place each.

Files:

1. `git mv src/features/uploads/upload-capacity.ts src/features/uploads/upload-capacity.service.ts` and `git mv src/features/uploads/multipart-upload.ts src/features/uploads/multipart-upload.service.ts`. Update the importers and the tests.
2. Change their functions to take `ports` instead of `(c, dependencies)`:

   ```ts
   export type UploadPorts = {
     presign: () => PresignService; // was dependencies.getPresignService(c)
     reservations: () => UploadReservationStore; // was dependencies.getUploadReservationStore(c)
     multipartState: () => MultipartUploadStateStore; // was dependencies.getMultipartUploadStateStore(c)
     readTotalUsageBytes: () => Promise<UsageScanResult>; // shape declared in upload.model.ts
     invalidateUsage: () => Promise<void>; // was invalidateR2UsageCache({ bucketName: c.env.R2_BUCKET })
     findUploadedObjectSize: (keyPrefix: string) => Promise<number | null>;
     waitUntil: ((promise: Promise<unknown>) => void) | null; // was the executionCtx lookup
   };
   ```

   - Put `UploadPorts` in `upload.model.ts`. Core may not import `platform`, so declare in `upload.model.ts` the usage-result shape the service actually reads (copy the needed fields of `R2UsageScanResult` from `platform/storage/r2-usage.ts`). Structural typing keeps the platform value assignable.
   - Each getter must be invoked exactly where the old code called `dependencies.getX(c)`, and the same number of times.
   - Build `ports` once per handler in the route with `createUploadPorts(c, dependencies)`, a function in `upload.routes.ts`.

3. New `src/features/uploads/upload-issue.service.ts`:
   - `issueSingleUpload(ports, input)` replaces the duplicated bodies at `upload.routes.ts:143-188` and `:544-591`.
   - `initMultipartUpload(ports, input)` replaces `:223-276` and `:593-648`.
   - The profile variants pass in their gate, size limit and rate-limit result. The rate limiter itself (`enforceProfileUploadRateLimit`, `c.env.PROFILE_UPLOAD_RATE_LIMITER`) stays in the route and runs at the same point.
   - Move `toUploadFailureError` here only if it has no HTTP types. Otherwise it stays in the route.
4. Move the multipart part, complete and abort logic (`:650-812`) into `multipart-upload.service.ts`, with one helper for the "abort remote, remove state, settle or remove reservation" sequence used at all three former copies.
   - First read the three copies. If their branches differ, the helper takes a parameter for each difference.
   - If they cannot be unified without changing the order of calls, keep separate functions and say so.
5. Move the settle logic (`:820-877`) into `upload-capacity.service.ts` as `settleSingleUpload(ports, input)`, with the `logger.warn` events unchanged.
6. Move pure checks to `upload.policy.ts`: the part-count limit (`:93-103`), part range and last-part length (`:664-674`), and the exact part set (`:696-723`).

Target: `upload.routes.ts` at about 450 lines or less.

Must not change: response bodies and status codes, reservation release on failure, D1 session creation count and order, log events, and the rate-limit fail-open behavior.

Verify: V; `test:workers`; extra `vitest run src/tests/uploads.routes.test.ts src/tests/upload-reservation.test.ts src/tests/storage-presign*.test.ts`.

Commit: `refactor(api): 업로드 라우트를 나누고 업로드 유스케이스에서 Context를 걷어내기`

### Task 16: Public and page-views — move pure logic out of handlers

Goal: `public.routes.ts` keeps only routing, cache wrapping and HTTP. Pure mapping and grouping live in core files. Handler registration and the canonical-path middleware stay exactly where they are.

Files:

1. New `src/features/public/public.policy.ts`:
   - the per-entity public sanitizers and helpers (`public.routes.ts:84-206`), including `withoutEditorInfo` and `sanitizePublicMediaUrls`
   - media content-type resolution and download name (`:208-298`)
   - photographer grouping and sorting as `buildPhotographerDirectory(...)` (`:629-693`)
   - view-count id parsing, dedupe, cap, normalise and zero-fill as `parseViewCountQuery` / `zeroFillViewCounts` (`:749-790`)

   Types come from other features' `*.model.ts` and `*.contract.ts` (type-only).

2. New `src/features/page-views/page-view.policy.ts`:
   - `DAILY_DETAILED_PAGE_VIEW_LIMIT` and the daily-cap decision (`page-view.routes.ts:161,208-215`)
   - analytics-event eligibility (`:245-251`)
   - the repeated `role === "unverified"` read check as `canReadPageViewStats(role)`, used by the four handlers
3. Do not merge the duplicated record flow in `public.routes.ts:695-741` with page-views. They are two endpoints with different request parsing. Both may call the new policy functions where the logic is identical line by line.
4. `public.routes.ts` keeps:
   - the media handler's R2 access (adapter → `platform/storage/r2-client`, allowed)
   - `respondWithPublicCache` calls with identical keys and tags
   - the canonical-path middleware at the same registration position

Must not change: cache keys and tags, `Cache-Control` headers, response bodies, route registration order (the route-table snapshot must not change).

Verify: V; extra `vitest run src/tests/public.routes.test.ts src/tests/page-views.routes.test.ts src/tests/route-table.snapshot.test.ts src/tests/view-counts.test.ts`; `test:workers`.

Commit: `refactor(api): 공개 조회와 페이지뷰의 순수 규칙을 policy로 분리하기`

### Task 17: Remaining features — extract pure policies

Goal: Move the pure rules still inline in small handlers into `<d>.policy.ts`. No service files here: after extraction these handlers are guard → policy → repository → audit, and a service would only pass calls through.

Files (create only where listed; move functions verbatim):

- `src/features/generations/generation.policy.ts`:
  - `canReadGenerationMembers` (from `isGlobalGenerationMemberReader`, `generation.routes.ts:210`)
  - `readGenerationIdSet` (`:213-229`)
  - `readMemberSortName` and the member projection/sort (`:231-243`, `:376-393`)

  The unique-error string parsing stays in the route. Do not change the repository's error behavior.

- `src/features/site-settings/site-settings.policy.ts`:
  - `normalizeInstagramId` (route copy `:39-41`; the repository copy at `site-settings.repository.ts:17` is replaced by an import only if identical)
  - home-hero normalisation (`:145-162`) as `normalizeSiteSettingsPatch(body)`
  - `canUpdateSiteSettings(role)`
- `src/features/graduation-snap/graduation-snap.policy.ts`: `toGraduationSnapUpdate` (`graduation-snap.routes.ts:90-136`) and the notice sanitize helper (`:58-68`).
- `src/features/recruiting-plan/recruiting-plan.policy.ts`:
  - `isPrivilegedActor` (keep the hard-coded roles exactly)
  - `sanitizeRecruitingPlanContentField`
  - `assertRecruitmentPeriod(startAt, endAt)` (`:114-118`)
- `src/features/audit/audit.policy.ts`: the restricted-resource table and the manager gate (`audit.routes.ts:32-36,69-73`) as `canReadAuditLogs(role, resourceType)`.
- dashboard: no new file. Its `readR2StorageUsage` is adapter logic; leave it.

Where `public.policy.ts` (Task 16) duplicates the graduation-snap or recruiting-plan sanitizers, import the new policy functions instead, but only if they are identical.

Must not change: messages, statuses, audit behavior.

Verify: V; extra `vitest run src/tests/generations*.test.ts src/tests/generation.reorder.test.ts src/tests/site-settings.routes.test.ts src/tests/graduation-snap.routes.test.ts src/tests/recruiting-plan.routes.test.ts src/tests/audit.routes.test.ts`; `coverage`.

Commit: `refactor(api): 남은 feature의 순수 규칙을 policy 파일로 분리하기`

### Task 18: Update architecture docs and stale path references

Goal: The documentation describes the enforced structure, and no doc or comment points at a deleted path.

Files:

1. Rewrite `apps/api/docs/architecture.md` (Korean, same tone as now) to match the code as it is after Tasks 1-17. Verify every path you cite with `ls`. Sections:
   - request flow
   - directory ownership table: `app/`, `features/<d>/` with core vs adapter files, `platform/{db,storage,auth}`, `shared/` kernel vs `http`/`openapi`
   - the allowed-imports matrix and documented exceptions (`shared/errors/queryError.ts` drizzle import; cross-feature `*.contract`/`*.model`/`audit/audit.service`/`audit.repository`)
   - how it is enforced (`pnpm boundaries` API layer pass + ESLint core block)
   - layer responsibilities (route / service / policy / model / repository)
   - "adding a feature" table (add `<d>.model.ts`; service only when a handler orchestrates)
   - regression guards (OpenAPI snapshot, route-table snapshot, d1-query-safety, `db:generate`, `vi.mock` path caveat)
   - `DataService` as the per-request composite in `app/data-service.ts`, and why it stays

   Remove the "남아 있는 호환 계층" claim that the facade will disappear, and the nonexistent `shared/auth/`.

2. Update path references only (no prose rewrites) in:
   - `README.md`, `apps/api/README.md`, `docs/monorepo-architecture.md` (internal direction line → `app → features → platform/shared`)
   - `apps/api/docs/permissions.md` (also fix `src/modules/attachments.ts` to the real file)
   - `docs/deployment-and-cutover.md:265` (auth-cli path)
   - comments in `apps/api/wrangler.jsonc` (comments only)
   - comment text in `apps/web` found by `grep -rn "apps/api/src/lib\|apps/api/src/infra" apps/web` (comment text only; no code)
3. `grep -rn "src/lib/\|src/infra/\|src/bindings/\|src/types/\|src/routes/\|lib/services" --include=*.md --include=*.ts --include=*.tsx --include=*.jsonc --include=*.mjs . | grep -v node_modules` must return nothing.

Verify: V; `pnpm format:check` (root); `build`; `test:workers`; `dbgen`.

Commit: `docs(api): 클린 아키텍처 구조와 계층 규칙을 문서에 반영하기`
