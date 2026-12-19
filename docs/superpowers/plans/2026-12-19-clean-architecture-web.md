## Global Constraints

The following decisions are binding. They come from the user and the orchestrator.

1. **Pragmatic clean architecture, not the textbook version.**
   - The core is the dependency rule: inner code (domain rules, application/use-case logic) must not import framework or infrastructure code (Next.js, fetch clients, server request APIs).
   - Ports (TS interfaces/types) go only at real infrastructure boundaries.
   - No DI container, no interface per use case, no presenter classes, no pass-through layers that only forward calls.
   - If a layer would be a trivial forwarder, do not create it. Fewer files are better when they do not mix concerns.
2. **Pure structural change.**
   - No behavior change and no HTTP/API contract change.
   - No DB schema change.
   - No UI or visual change.
   - No change to cache tags or their semantics.
   - No new dependencies.
3. The rules must be enforced by tooling (ESLint and tests) so they cannot silently erode.
4. Untracked `magnum-store-gallery/` and `yonyoung-site/` in the main checkout are out of scope.
5. **Deployment config.** Do not change wrangler.jsonc, `next.config.ts` behavior, nixpacks or CI workflows. The one exception is a moved path that must be updated (only `next.config.ts` `images.loaderFile`, in Task 104).

### Web-specific invariants

**Scope and process**

- Work in the repository root `/Users/jhyunwoo/workspace/yonyoung-refactor` (a git worktree, branch `refactor/clean-architecture`).
- Edit only files under `apps/web/`. Never edit:
  - `apps/api/**`, `packages/**`, `tooling/**` or root config files;
  - `apps/web/PLAN.md` (historical);
  - `apps/web/tests/e2e/**`.
- Make one commit per task, with exactly the given message. Do not push. Do not amend earlier commits. If a verification step fails and you cannot fix it within the task's scope, stop. Leave the work uncommitted and report.

**How to move files**

- Use `git mv` (create the target folder first). Keep file contents byte-identical except for:
  - import specifiers;
  - edits the task explicitly lists;
  - code comments that name a moved path.
- Remove folders left empty.
- No re-export shims at old paths, no `index.ts` barrels, no `export * from`.
- Use only `@/…` aliases. Never write `../` imports. `./x` is allowed only for a file in the same folder.
- After every move, `git grep -n "<old module path without extension>" -- apps/web ':!apps/web/PLAN.md' ':!apps/web/**/*.md'` must print nothing. Markdown docs are fixed in Task 111.

**Tests and test guards**

- Tests are **not typechecked** (`tsconfig.typecheck.json` excludes `tests`).
- Update every `vi.mock("…")`, `vi.doMock`, `vi.importActual`, `import("…")` and `typeof import("…")` path string that names a moved module.
- Record the passed-test count before and after: `pnpm --filter @yonyoung/web test:unit 2>&1 | grep -E "Tests +[0-9]+"`. The number of tests must be unchanged unless the task says it adds tests.
- **Coverage list.** `apps/web/vitest.config.ts` `test.coverage.include` lists exact source paths. When you move a listed file, update the path. Do not change the thresholds.
- **Proxy allowlist test.** `apps/web/tests/unit/server/security/api-proxy-prefixes.test.ts` (`API_CLIENT_SOURCE_FILES`) scans source files for API path literals. When a scanned file moves, update the list so that the same files are still scanned.

**Next.js semantics that must not change**

- `"use server"` files: every exported value is a callable server action. Never add a non-action export to an `actions/` file. Keep the directive as the first statement.
- `"use cache"` functions keep their `cacheTag`/`cacheLife` calls exactly. Do not edit `apps/web/server/cache/tags.ts`.
- Never remove an existing `import "server-only";` or `"use client";`.

**Commands**

Run commands from the repo root:

| Check            | Command                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| typecheck        | `pnpm --filter @yonyoung/web typecheck`                                                                           |
| lint             | `pnpm --filter @yonyoung/web lint`                                                                                |
| unit tests       | `pnpm --filter @yonyoung/web test:unit`                                                                           |
| unit coverage    | `pnpm --filter @yonyoung/web test:unit:coverage`                                                                  |
| format           | `pnpm --filter @yonyoung/web format:check` (fix with `pnpm --filter @yonyoung/web exec prettier --write <files>`) |
| package boundary | `pnpm boundaries`                                                                                                 |
| build            | `node tooling/run-with-web-mock-api.mjs pnpm --filter @yonyoung/web build`                                        |

**End-to-end gate (orchestrator addition, binding).** Every task from 102 on must also pass, after its other checks and before committing:
`CI=1 pnpm --filter @yonyoung/web test:e2e:full` (baseline on the unmodified code: 323 passed, 11 skipped; run `pnpm --filter @yonyoung/web typecheck` before `lint` in a fresh checkout because web ESLint needs the `.next/types` that `next typegen` creates). Without `CI=1`, `tests/e2e/page-view-stats.spec.ts` is flaky locally on the unmodified code too; with `CI=1` it passes.

**Spec:** `docs/superpowers/specs/2026-12-19-clean-architecture-web-design.md`.

### Target architecture (for orientation; the tasks below implement it)

- Each feature is laid out as `features/<feature>/{model,server,actions,client}/`:
  - `model` holds pure TS;
  - `server` holds server-only code (`import "server-only"`);
  - `actions` holds only `"use server"` modules;
  - `client` holds browser code.
- Features contain no React components. Shared components live in `app/_components`, `app/(home)/_components`, `app/(dashboard)/_components` or `components/`.
- Feature dependency graph: `auth → ∅`, `media → ∅`, `seo → media`, `public → media`, `dashboard → auth, media`.
- `shared/` is domain-free. `server/` is server platform infrastructure. `lib/` holds only the shadcn `cn`.

---

### Task 101: Fix lint boundary override and add path guards

**Goal.** Before any file moves, close two enforcement holes:

- the package-boundary ESLint patterns are clobbered by the layer rules;
- relative `../` imports could bypass alias-based rules.

Also add a test that every mocked or dynamically imported `@/` path in tests resolves to a real file.

**Edit `apps/web/eslint.config.mjs`:**

1. Below the imports, add:
   ```js
   const boundaryPatterns =
     nextArchitectureRules["no-restricted-imports"][1].patterns;
   const NO_PARENT_RELATIVE = {
     regex: "^\\.\\.(/|$)",
     message:
       "상위 경로 상대 import 대신 @/ 별칭을 쓴다. 계층 규칙이 경로 철자로 우회되지 않게 한다.",
   };
   const restrictImports = (patterns = []) => ({
     "no-restricted-imports": [
       "error",
       { patterns: [...boundaryPatterns, NO_PARENT_RELATIVE, ...patterns] },
     ],
   });
   ```
2. Change the base object `{ files: ["**/*.ts", "**/*.tsx"], rules: nextArchitectureRules }` to `rules: restrictImports()`.
3. In the three existing layer objects (`shared/**`, `features/**`, `server/**`), replace each `"no-restricted-imports": ["error", { patterns: [ …X… ] }]` with `...restrictImports([ …X… ])`. Keep each existing `group`/`message` entry unchanged.
4. If ESLint rejects the `regex` key, use `group: ["../*", "../**"]` with the same message instead.

**Fix relative imports in tests.** Replace the `../../app/…` imports with `@/app/…`:

- `apps/web/tests/unit/sentry-error-boundary.test.tsx:5`
- `apps/web/tests/component/sign-in-page-client.test.tsx:4`
- any other `../` import that lint now reports

**Create `apps/web/tests/unit/app-shared/architecture-layout.test.ts`:**

- Follow the style of `tests/unit/app-shared/route-group-isolation.test.ts`: node `fs` and `path`, relative to `process.cwd()` (which is `apps/web` under vitest).
- Name the describe `"architecture layout"`. Add one test, `"테스트의 모듈 경로 문자열은 실제 파일을 가리킨다"`:
  - Walk `tests/**/*.{ts,tsx}`.
  - Collect every specifier matching `/(?:vi\.(?:mock|doMock|importActual)|import)\(\s*["'](@\/[^"']+)["']/g`.
  - Resolve `@/x` by trying `x`, `x.ts`, `x.tsx`, `x/index.ts` and `x/index.tsx` under the app root.
  - `expect(missing).toEqual([])`.
- Later tasks add tests to this file. Keep a small exported-free helper `walk(dir, filter)` at the top.

**Must not change.** Any rule severity. Any existing message text. `packages/eslint-config`.

**Verify:**

- typecheck, lint, test:unit (count +1), format:check
- Deliberate-violation check:
  1. Temporarily add `import "../server/env";` to `apps/web/shared/utils/trim-to-null.ts`. lint must report `no-restricted-imports`.
  2. Temporarily add `import "apps/api/src/index";` to the same file. lint must report `no-restricted-imports`.
  3. Revert both.

**Commit:** `refactor(web): 계층 import 규칙이 패키지 경계 규칙을 덮어쓰지 않게 하고 상대 경로 우회와 낡은 mock 경로를 막기`

---

### Task 102: Move the browser BFF client and observability into shared

**Goal.** Two moves:

- `adminRequest` (the domain-free browser → BFF JSON client) moves to `shared/`, so the media feature can use it without depending on dashboard.
- `lib/observability` moves to `shared/`, so `lib/` holds only the shadcn `cn` helper.

**Moves (`git mv`):**

| From                                                            | To                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| `apps/web/features/dashboard/api/admin-api/http.ts`             | `apps/web/shared/http/admin-request.ts`                 |
| `apps/web/tests/unit/features/dashboard/admin-api-http.test.ts` | `apps/web/tests/unit/shared/http/admin-request.test.ts` |
| `apps/web/lib/observability/report-client-error.ts`             | `apps/web/shared/observability/report-client-error.ts`  |
| `apps/web/lib/observability/sampling.ts`                        | `apps/web/shared/observability/sampling.ts`             |
| `apps/web/lib/observability/sentry-client.ts`                   | `apps/web/shared/observability/sentry-client.ts`        |
| `apps/web/lib/observability/sentry.ts`                          | `apps/web/shared/observability/sentry.ts`               |

**Update every importer and mock path.** Use `git grep -n "admin-api/http\|lib/observability" -- apps/web`. Expected importers:

- `features/dashboard/api/admin-api/resources.ts`
- `features/dashboard/api/admin-api/upload.ts`
- `app/(dashboard)/dashboard/stats/stats-view.tsx`
- `app/(dashboard)/_components/dashboard-page-views-client.tsx`
- `app/global-error.tsx`
- `app/(home)/error.tsx`
- `app/(dashboard)/dashboard/error.tsx`
- `app/_components/web-vitals-reporter.tsx`
- `instrumentation-client.ts`
- `sentry.server.config.ts`
- `sentry.edge.config.ts`
- tests:
  - `tests/unit/features/dashboard/upload-batch.test.ts`
  - `upload-settlement.test.ts`
  - `upload-timeout.test.ts`
  - `tests/unit/sentry*.test.ts*`
  - `tests/unit/instrumentation-client-sentry.test.ts`
  - `tests/unit/observability-client-helpers.test.ts`

**Must not change.**

- Function bodies, exported names, the request timeout and CSRF headers.
- The `sentry.*.config.ts` content beyond the import line.
- `lib/utils.ts`, `components.json`.

**Verify:** typecheck, lint, test:unit (count unchanged), format:check, boundaries, build.

**Commit:** `refactor(web): 브라우저 BFF 요청과 관측 도구를 shared 로 옮기기`

---

### Task 103: Lay out the auth feature in layers and take over identity rules

**Goal.** Put `features/auth` into `model/server/client`. Move the user/role display and profile rules out of `features/dashboard/members/` into `features/auth/model/`. These rules are identity rules used by both route groups and by auth itself. The move removes the auth → dashboard import.

**Moves (`git mv`):**

| From                                                           | To                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------- |
| `apps/web/features/auth/profile/profile-form-model.ts`         | `apps/web/features/auth/model/profile-form-model.ts`          |
| `apps/web/features/auth/profile/read-editable-profile-data.ts` | `apps/web/features/auth/server/read-editable-profile-data.ts` |
| `apps/web/features/dashboard/members/display-name.ts`          | `apps/web/features/auth/model/display-name.ts`                |
| `apps/web/features/dashboard/members/member-role-label.ts`     | `apps/web/features/auth/model/member-role-label.ts`           |
| `apps/web/features/dashboard/members/user-profile.ts`          | `apps/web/features/auth/model/user-profile.ts`                |

**Update every importer** in app/, features/ (`dashboard/members/member-directory.ts`, `member-role-options.ts`, `dashboard/ui/audit-display.ts`, …) and tests/.

`features/auth/{model,server,client}` already exist for the other files. Leave them.

**Must not change.** Any function body or export name.

**Verify:** typecheck, lint, test:unit (count unchanged), format:check.

**Commit:** `refactor(web): auth 를 model·server·client 계층으로 나누고 사용자 표시 규칙을 auth 로 옮기기`

---

### Task 104: Lay out the media feature in layers and take over presigned upload

**Goal.** Put `features/media` into `model/server/client`, and move the presigned-upload client from dashboard into media. This removes the media → dashboard import. Move the one React component to `app/_components`. Make pure models stop depending on the browser module for the `ImageDimensions` type.

**Moves (`git mv`).** All sources are under `apps/web/features/`.

To `features/media/model/`:

- `media/images/image-utils.ts`
- `media/images/cloudflare-image-loader.ts`
- `media/images/parse-image-dimensions.ts`
- `media/rich-text/rich-text.ts`
- `media/upload/weighted-upload-progress.ts`

To `features/media/client/`:

- `media/images/read-image-dimensions.ts`
- `media/upload/image-upload-state.ts`
- `media/upload/use-image-upload-state.ts`
- `media/upload/use-detail-image-field.ts`
- `media/upload/use-selected-image-file.ts`
- `media/upload/detail-image-upload.ts`
- `media/upload/detail-image-sync.ts`
- `media/upload/upload-cover-once.ts`
- `dashboard/api/admin-api/upload.ts` → `media/client/presign-upload.ts` (renamed)
- `dashboard/api/admin-api/upload-batch.ts` → `media/client/presign-upload-batch.ts` (renamed)

Other moves:

- `media/images/remote-image-dimensions.ts` → `features/media/server/remote-image-dimensions.ts`
- `media/rich-text/rich-text-content.tsx` → `apps/web/app/_components/rich-text-content.tsx`
- Test files: `git mv` `apps/web/tests/unit/features/dashboard/{upload-batch,upload-content-type,upload-settlement,upload-timeout}.test.ts` → `apps/web/tests/unit/features/media/`.

**Edits:**

1. **`ImageDimensions` type.** Cut its declaration from `media/client/read-image-dimensions.ts` and paste it, exported, into `media/model/parse-image-dimensions.ts`. `read-image-dimensions.ts` then imports the type from `@/features/media/model/parse-image-dimensions`. Point every other `ImageDimensions` importer at the model file:
   - `features/public/model/home-hero-feature.ts`
   - `media/server/remote-image-dimensions.ts`
   - `media/client/detail-image-upload.ts`
   - `app/(home)/page.tsx`
   - `app/(home)/archive/exhibitions/page.tsx`
   - `app/(home)/_components/hero-showcase.tsx`
   - `app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-settings-form.tsx`
   - tests
2. **`apps/web/next.config.ts`.** Set `loaderFile: "./features/media/model/cloudflare-image-loader.ts"` and update the comment path on the line above. No other change.
3. **`apps/web/app/(dashboard)/globals.css`** (comment near line 420): change the path in the comment to `app/_components/rich-text-content.tsx`.
4. **`vitest.config.ts` coverage include:**
   - `features/media/images/read-image-dimensions.ts` → `features/media/client/read-image-dimensions.ts`
   - `features/media/upload/image-upload-state.ts` → `features/media/client/image-upload-state.ts`
   - `features/media/rich-text/rich-text.ts` → `features/media/model/rich-text.ts`
5. **`api-proxy-prefixes.test.ts`:** add `...collectTypeScriptFiles("features/media/client"),` to `API_CLIENT_SOURCE_FILES`, so `PRESIGN_PATHS` stays scanned.
6. **Importers.** Update every importer and every `vi.mock` path, e.g. `"@/features/dashboard/api/admin-api/upload"` → `"@/features/media/client/presign-upload"`.

**Must not change.** Any function body. `PRESIGN_PATHS` values. Upload timeouts and concurrency. The rendered markup of `rich-text-content.tsx`.

**Verify:**

- typecheck, lint, test:unit:coverage (count unchanged), format:check, build
- `git grep -n "features/media/\(images\|upload\|rich-text\)/" -- apps/web ':!*.md'` prints nothing.

**Commit:** `refactor(web): media 를 계층으로 나누고 presigned 업로드를 dashboard 에서 media 로 옮기기`

---

### Task 105: Move dashboard pure rules into model and split generation options

**Goal.** Collect the dashboard's pure rules into one flat `features/dashboard/model/`. Split `generation-options.ts`:

- the pure view-model stays in `model/`, so client components no longer import a server module for a type;
- the server use case goes to `server/`.

Fold the one-file `features/mcp` into dashboard.

**Moves (`git mv`) into `apps/web/features/dashboard/model/`.** All sources are under `apps/web/features/`.

- `dashboard/generation/dashboard-generation-route.ts`
- `dashboard/generation/generation-access.ts`
- `dashboard/generation/generation-options.ts`
- `dashboard/graduation-snap/graduation-snap-form.ts`
- `dashboard/members/decode-member-id.ts`
- `dashboard/members/member-directory.ts`
- `dashboard/members/member-role-options.ts`
- `dashboard/members/member-selection.ts`
- `dashboard/settings/dashboard-settings-menu.ts`
- `dashboard/settings/home-hero-options.ts`
- `dashboard/stats/insights-chart-data.ts`
- `dashboard/stats/insights-format.ts`
- `dashboard/stats/stats-range.ts`
- `dashboard/ui/audit-display.ts`
- `mcp/mcp-tool-groups.ts`

Other moves:

- `dashboard/generation/generation-fetcher.ts` → `apps/web/features/dashboard/server/generation-fetcher.ts`
- `apps/web/tests/unit/features/mcp/mcp-tool-groups.test.ts` → `apps/web/tests/unit/features/dashboard/mcp-tool-groups.test.ts`

**Split `model/generation-options.ts`:**

1. Create `apps/web/features/dashboard/server/generation-options.ts`. Its first line is `import "server-only";`. Move `getAccessibleDashboardGenerationOptions` into it verbatim, with the imports it needs:
   - `serverAuthGuard`
   - `AuthSession` type
   - `fetchGenerationsFromServer` from `@/features/dashboard/server/generation-fetcher`
   - `getAccessibleGenerations`
   - `asRecord`
   - `trimToNull`
   - `DashboardGenerationOption`, `withCurrentUserUpdatedByFallback` and `toGenerationOption` from `@/features/dashboard/model/generation-options`
2. In the model file:
   - add `export` to `withCurrentUserUpdatedByFallback` and `toGenerationOption`;
   - delete imports that become unused.
3. The model file keeps `DashboardGenerationOption`, `resolveGenerationOptionFromRouteName` and the two helpers. It must import nothing from `@/features/auth/server`, `@/features/dashboard/server`, `next` or `react`.
4. Repoint the importers:
   - `app/(dashboard)/layout.tsx` and `app/(dashboard)/dashboard/[generationName]/_lib/resolve-generation.ts` import `getAccessibleDashboardGenerationOptions` from the server file.
   - Type and pure imports go to the model file.

**Other edits:**

- `api-proxy-prefixes.test.ts`: `"features/dashboard/generation/generation-fetcher.ts"` → `"features/dashboard/server/generation-fetcher.ts"`.
- Update every importer and mock path, including `vi.mock("@/features/dashboard/generation/generation-fetcher")`.
- Remove the empty folders:
  - `features/dashboard/{generation,graduation-snap,members,settings,stats,ui}`
  - `features/mcp`

**Must not change.** Function bodies, except adding `export` to the two helpers. The `"use cache"` body of `generation-fetcher.ts`.

**Verify:** typecheck, lint, test:unit (count unchanged), format:check.

**Commit:** `refactor(web): dashboard 순수 규칙을 model 로 모으고 기수 옵션을 순수 부분과 서버 부분으로 나누기`

---

### Task 106: Lay out dashboard server, actions and client

**Goal.** After this task, `features/dashboard/actions/` holds only `"use server"` action modules.

- Server-only helpers move to `server/`.
- Pure result types and policy move to `model/`.
- `next/navigation` leaves the policy module.
- The client gateway becomes one file that also owns the two admin reads currently hard-coded in app/.

**Create `apps/web/features/dashboard/model/admin-write-result.ts`.** Cut the `AdminWriteActionFailure` and `AdminWriteActionResult` type declarations verbatim from `actions/admin-write-core.ts` and paste them here, exported.

**Moves and splits.** Source paths below are relative to `apps/web/features/dashboard/`.

- `actions/action-input.ts` → `model/action-input.ts` (`git mv`). Import `AdminWriteActionFailure` from `@/features/dashboard/model/admin-write-result`.
- `actions/admin-write-access.ts` → `model/admin-write-access.ts` (`git mv`).
  - Keep `AdminWriteAccessScope` and `canPerformAdminWrite`.
  - Cut `assertAdminWriteAccess` and the `next/navigation` import.
  - Create `server/admin-write-access.ts`. Its first line is `import "server-only";`. It contains `assertAdminWriteAccess` verbatim, importing `forbidden` from `next/navigation` and `canPerformAdminWrite`/`AdminWriteAccessScope` from the model file.
- `actions/admin-write-core.ts` → `server/admin-write-core.ts` (`git mv`). It imports:
  - the result types from `model/admin-write-result`;
  - `assertAdminWriteAccess` from `server/admin-write-access`;
  - `AdminWriteAccessScope` from `model/admin-write-access`;
  - `parseActionInput` from `model/action-input`.

  It keeps exporting `toSessionUnavailableFailure`, `readNoContentSchema` and `writeRequest`. It does **not** re-export the types.

- Every remaining `actions/*.ts` file imports:
  - `type AdminWriteActionResult` from `@/features/dashboard/model/admin-write-result`;
  - `writeRequest`/`readNoContentSchema`/`toSessionUnavailableFailure` from `@/features/dashboard/server/admin-write-core`.
- `services/admin-read-service.ts` → `server/admin-read-service.ts` (`git mv`).
- `system/dashboard-runtime-meta.ts` → `server/dashboard-runtime-meta.ts` (`git mv`).
- `api/admin-api/resources.ts` → `client/admin-api.ts` (`git mv`).
  - Paste the two functions of `api/admin-api/action-results.ts` (`unwrapAdminWriteActionResult`, `bindAdminWriteAction`) verbatim above `withOptionalQuery`, then `git rm` `action-results.ts`.
  - Import the result type from `model/admin-write-result`.
  - Inside `adminResourceApi`, after `listAuditLogs`, add:
    ```ts
    getVisitorInsights: (search: string) =>
      apiRequest.get<ApiVisitorInsights>(`/admin/page-views/insights?${search}`),
    getDashboardPageViewStats: () =>
      apiRequest.get<ApiPageViewStats>("/admin/page-views/dashboard"),
    ```
    The two types come from `@yonyoung/contracts`.
  - In `app/(dashboard)/dashboard/stats/stats-view.tsx:90-93`, replace the `adminRequest<ApiVisitorInsights>(…, "GET")` call with `adminResourceApi.getVisitorInsights(toInsightsApiSearch(query))`.
  - In `app/(dashboard)/_components/dashboard-page-views-client.tsx:87`, replace `adminRequest<ApiPageViewStats>("/admin/page-views/dashboard", "GET")` with `adminResourceApi.getDashboardPageViewStats()`.
  - Remove imports that become unused.

**Tests.**

- Update all mock and import paths:
  - `vi.mock("@/features/dashboard/api/admin-api/resources")` in 10 `tests/component/*` files → `"@/features/dashboard/client/admin-api"`.
  - `admin-write-access` mocks → `"@/features/dashboard/server/admin-write-access"`.
  - `admin-write-core` mocks → `"@/features/dashboard/server/admin-write-core"`.
  - `tests/unit/features/dashboard/admin-action-results.test.ts` imports from `client/admin-api`.
- `tests/unit/features/dashboard/admin-write-access.test.ts` imports `canPerformAdminWrite` from the model file and `assertAdminWriteAccess` from the server file.

**Config edits.**

- `vitest.config.ts` coverage: replace `features/dashboard/actions/admin-write-access.ts` with two entries, `features/dashboard/model/admin-write-access.ts` and `features/dashboard/server/admin-write-access.ts`.
- `api-proxy-prefixes.test.ts`: `collectTypeScriptFiles("features/dashboard/api/admin-api")` → `collectTypeScriptFiles("features/dashboard/client")`.
- Remove the empty folders `features/dashboard/{api,services,system}`.

**Must not change.**

- Any action's path, method, schemas, `accessScope` or `tags`.
- The `writeRequest`/`readAdminResource` bodies.
- The `adminResourceApi` existing keys.

**Verify:**

- typecheck, lint, test:unit:coverage (count unchanged), format:check, build
- Each file in `features/dashboard/actions/` starts with `"use server";`.

**Commit:** `refactor(web): dashboard 액션 폴더에는 서버 액션만 두고 쓰기 코어·읽기·클라이언트 게이트웨이를 계층별로 옮기기`

---

### Task 107: Lay out the public feature in layers and move co-located tests

**Goal.** Put `features/public` into `model/server/client`, and move its four co-located tests into `tests/`. After this task no test lives under `features/`.

**Moves (`git mv`).** Sources are relative to `apps/web/features/public/`.

| From                               | To                               |
| ---------------------------------- | -------------------------------- |
| `services/public-read-service.ts`  | `server/public-read-service.ts`  |
| `services/public-static-params.ts` | `server/public-static-params.ts` |
| `services/use-view-counts.ts`      | `client/use-view-counts.ts`      |
| `analytics/engagement-timer.ts`    | `client/engagement-timer.ts`     |
| `analytics/visitor-identity.ts`    | `client/visitor-identity.ts`     |
| `theme/theme-mode.ts`              | `client/theme-mode.ts`           |

Move the co-located tests into `apps/web/tests/unit/features/public/`, keeping their file names:

- `model/graduation-snap.test.ts`
- `model/home-hero-feature.test.ts`
- `model/home-hero.test.ts`
- `services/public-read-service.test.ts`

In them, convert any `./…` import or mock path to its `@/features/public/…` path.

**Edits:**

- In `vitest.config.ts`, remove `"features/**/*.test.ts"` from the `unit` project's `include`.
- In `api-proxy-prefixes.test.ts`, change `"features/public/services/public-read-service.ts"` to `"features/public/server/public-read-service.ts"`.
- Update every importer and mock path, including `vi.mock("@/features/public/services/public-read-service")` and the dynamic `import(…)`.
- Remove the empty folders `services`, `analytics` and `theme`.

**Must not change.** The `"use cache"` functions, the cache profiles, `"use client"` directives and test bodies.

**Verify:**

- typecheck, lint, test:unit, format:check
- The test count is unchanged. Check this explicitly: the moved tests must still run, under `tests/unit/features/public/`.

**Commit:** `refactor(web): public 을 계층으로 나누고 features 안의 테스트를 tests 로 옮기기`

---

### Task 108: Lay out the seo feature in layers

**Goal.** Put `features/seo` into `model/server`, and move the JSON-LD React component to `app/_components`. Features must hold no components.

**Moves (`git mv`).** Sources are relative to `apps/web/features/seo/`.

| From                                 | To                                     |
| ------------------------------------ | -------------------------------------- |
| `metadata/page-seo.ts`               | `server/page-seo.ts`                   |
| `metadata/seo.ts`                    | `server/seo.ts`                        |
| `og/og-card.tsx`                     | `server/og-card.tsx`                   |
| `og/og-cover-image.ts`               | `server/og-cover-image.ts`             |
| `structured-data/schema-builders.ts` | `model/schema-builders.ts`             |
| `structured-data/json-ld.tsx`        | `apps/web/app/_components/json-ld.tsx` |

`seo.ts` builds a Next `Metadata` and therefore belongs in `server/`. `page-seo.ts` depends on it.

**Edits:**

- Update every importer: about 27 (home) files, 3 (dashboard) files, `opengraph-image.tsx` routes, `app/sitemap.ts`/`robots.ts`/`manifest.ts` if they import these, and tests in `tests/unit/features/seo/*`.
- Test files keep their locations.
- Remove the empty folders `metadata`, `og` and `structured-data`.

**Must not change.**

- `og-card.tsx` font loading. It uses `process.cwd()` and does not depend on its own location.
- `PAGE_SEO` content.
- JSON-LD output.

**Verify:** typecheck, lint, test:unit (count unchanged), format:check.

**Commit:** `refactor(web): seo 를 계층으로 나누고 JSON-LD 컴포넌트를 app 으로 옮기기`

---

### Task 109: Move pure dashboard rules out of app and deduplicate identical helpers

**Goal.** Move the pure, unit-tested domain rules that live in route folders into `features/dashboard/model/`, so they fall under the model purity rules. Replace byte-equivalent helper copies with one shared implementation.

**Moves (`git mv`):**

| From                                                                                         | To                                                                     |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `apps/web/app/(dashboard)/dashboard/settings/generations/generation-management-shared.ts`    | `apps/web/features/dashboard/model/generation-management.ts`           |
| `apps/web/app/(dashboard)/dashboard/settings/generations/generation-management-selectors.ts` | `apps/web/features/dashboard/model/generation-management-selectors.ts` |
| `apps/web/app/(dashboard)/_components/linktree-shared.ts`                                    | `apps/web/features/dashboard/model/linktree.ts`                        |

**Purity check.** Before moving each file, check its imports. If it imports `react`, `next/*`, `@/app/…`, `@/server/…` or any `features/*/{server,client}` module, do **not** move that file, and report it in the final message.

**Update importers:**

- `generation-management-client.tsx`
- `use-generation-management.ts`
- `generation-member-assign-panel.tsx`
- the linktree components and pages
- tests:
  - `tests/unit/features/dashboard/generation-management-selectors.test.ts`
  - `tests/unit/app-shared/dashboard-shared.test.ts`
  - any other test

**Deduplicate. Replace only these copies, whose behavior is verified identical:**

1. **`isValidHttpUrl`.**
   - Create `apps/web/shared/utils/is-valid-http-url.ts`. It exports `isValidHttpUrl(value: string): boolean`, with the body of `app/(dashboard)/_components/linktree-item-edit-form.tsx:21-28`.
   - Delete the local definitions and import the shared one in:
     - `linktree-item-edit-form.tsx:21`
     - `linktree-create-form.tsx:25`
     - `linktree-group-detail.tsx:41` (defined inside the component)
     - `attachment-manager.tsx:66`
2. **`formatFileSize`.**
   - Create `apps/web/shared/utils/format-file-size.ts`. It exports `formatFileSize(bytes: number): string`, with the body of `app/(dashboard)/_components/attachment-manager.tsx:26-41`.
   - Delete the copies in `attachment-manager.tsx` (including its `export`) and `app/(home)/_components/attachment-list.tsx:10`, and import the shared one.
   - Repoint any test that imported `formatFileSize` from `attachment-manager`.
3. **`clampProgress`.**
   - Move the exported `clampProgress` from `features/media/client/presign-upload.ts` to `features/media/model/weighted-upload-progress.ts` (exported, same body). `presign-upload.ts` imports it from there.
   - Delete the local copy in `app/(dashboard)/_components/upload-progress-bar.tsx:7` and import it from the model file.
   - Repoint tests.
4. **`toNullableText`.** In `app/(dashboard)/_components/member-edit-form.tsx:36`, delete `toNullableText` and replace its calls with `trimToNull` from `@/shared/utils/trim-to-null`. The behavior is identical for string input.

Do not merge any other similar-looking helper.

**Must not change.** Rendered markup. Error messages. Any role or permission logic (moved verbatim).

**Verify:**

- typecheck, lint, test:unit (count unchanged), format:check
- `git grep -n "const isValidHttpUrl\|const formatFileSize\|const clampProgress\|toNullableText" -- apps/web` shows only the shared definitions.

**Commit:** `refactor(web): 라우트 폴더의 순수 대시보드 규칙을 model 로 옮기고 똑같은 헬퍼 사본을 하나로 합치기`

---

### Task 110: Enforce the layer and feature rules

**Goal.** Turn the target architecture into lint errors and static tests, and mark every server module `server-only`.

**Precondition.** Run `find apps/web/features -type f | sort`. Every file must be under:

- `features/<auth|dashboard|media|public|seo>/<model|server|actions|client>/`

If any file is outside these folders, stop and report.

**Add `server-only` markers.** For every file in `apps/web/features/*/server/**` that lacks it, add `import "server-only";` as the first line. Find them with `grep -L 'import "server-only"' apps/web/features/*/server/*`. Expected list:

- `auth/server/auth-guard.ts`
- `auth/server/auth-server.ts`
- `dashboard/server/generation-fetcher.ts`
- `seo/server/seo.ts`
- `seo/server/page-seo.ts`

**Edit `apps/web/eslint.config.mjs`.** Keep the Task 101 helpers.

1. Remove the old `features/**` layer object.
2. Replace the `shared/**` and `server/**` objects, and add one for `components`/`lib`, using `ban`:

   ```js
   const ban = (regex, message) => ({ regex, message });
   ```

   | Object                                                                      | Bans                                                                                                                                                                                                                |
   | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | shared                                                                      | `ban("^@/(app\|features\|server\|components\|lib)(/\|$)", "shared 는 도메인과 런타임 경계를 모르는 최하위 계층이다.")` and `ban("^(server-only\|next/headers\|next/cache)$", "shared 는 클라이언트에서도 쓰인다.")` |
   | server                                                                      | `ban("^@/(app\|features\|components\|lib)(/\|$)", "server 는 요청 처리 플랫폼이다. app/features 를 import 하면 의존이 뒤집힌다.")`                                                                                  |
   | components/lib (`files: ["components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"]`) | `ban("^@/(app\|features\|server)(/\|$)", "디자인 시스템은 도메인을 모른다.")`                                                                                                                                       |

3. Add generated feature configs before `globalIgnores`:

   ```js
   const FEATURE_DEPENDENCIES = {
     auth: [],
     media: [],
     seo: ["media"],
     public: ["media"],
     dashboard: ["auth", "media"],
   };
   const FRAMEWORK =
     "^(react|react-dom|next|server-only|client-only|better-auth|motion)(/|$)|^node:|^@(better-auth|uppy|sentry|tiptap|dnd-kit)/";
   const NOT_UI = ban(
     "^@/(app|components|lib)(/|$)",
     "feature 는 화면을 모른다. 조립은 app 이 한다.",
   );
   const NOT_REACT_HELPERS = ban(
     "^@/shared/react(/|$)",
     "React 훅은 client 계층과 app 에서만 쓴다.",
   );
   const FEATURE_LAYERS = {
     model: [
       NOT_UI,
       NOT_REACT_HELPERS,
       ban(
         "^@/server(/|$)",
         "model 은 순수 규칙이다. 서버 플랫폼은 server 계층에서 쓴다.",
       ),
       ban(
         "^@/shared/(observability(/|$)|http/admin-request$)",
         "model 은 부수 효과가 있는 모듈을 쓰지 않는다.",
       ),
       ban(
         "^@/features/[^/]+/(server|actions|client)(/|$)",
         "model 은 다른 계층을 모른다.",
       ),
       ban(FRAMEWORK, "model 은 프레임워크·런타임 API 를 import 하지 않는다."),
     ],
     server: [
       NOT_UI,
       NOT_REACT_HELPERS,
       ban(
         "^@/features/[^/]+/(actions|client)(/|$)",
         "server 는 actions/client 를 import 하지 않는다.",
       ),
     ],
     actions: [
       NOT_UI,
       NOT_REACT_HELPERS,
       ban(
         "^@/features/[^/]+/client(/|$)",
         "서버 액션은 client 계층을 import 하지 않는다.",
       ),
     ],
     client: [
       ban(
         "^@/(app|server)(/|$)",
         "client 는 브라우저 번들이다. 서버 플랫폼과 라우트를 끌어오지 않는다.",
       ),
       ban(
         "^@/features/[^/]+/server(/|$)",
         "client 가 서버에 닿는 길은 actions/ 의 서버 액션뿐이다.",
       ),
       ban(
         "^(server-only|next/headers|next/cache)$|^node:",
         "client 는 서버 전용 API 를 쓰지 않는다.",
       ),
     ],
   };
   const featureBans = (feature) => {
     const allowed = [feature, ...FEATURE_DEPENDENCIES[feature]];
     const banned = Object.keys(FEATURE_DEPENDENCIES).filter(
       (name) => !allowed.includes(name),
     );
     return banned.length === 0
       ? []
       : [
           ban(
             `^@/features/(${banned.join("|")})(/|$)`,
             `features/${feature} 는 ${allowed.join(", ")} 만 import 할 수 있다.`,
           ),
         ];
   };
   ```

   In the config array:

   ```js
   ...Object.keys(FEATURE_DEPENDENCIES).flatMap((feature) =>
     Object.entries(FEATURE_LAYERS).map(([layer, patterns]) => ({
       files: [`features/${feature}/${layer}/**/*.{ts,tsx}`],
       rules: restrictImports([...patterns, ...featureBans(feature)]),
     })),
   ),
   {
     files: ["features/*/model/**/*.{ts,tsx}"],
     rules: {
       "no-restricted-globals": [
         "error",
         ...["fetch", "window", "document", "localStorage", "sessionStorage", "navigator"].map(
           (name) => ({ name, message: "model 은 런타임 API 를 직접 쓰지 않는다. client/ 또는 server/ 로 옮긴다." }),
         ),
       ],
     },
   },
   ```

4. Update the Korean header comment: write the dependency direction as `app → features(actions·client → model, server → model) → shared` and `server → shared`.

**Extend `apps/web/tests/unit/app-shared/architecture-layout.test.ts`** with four tests:

| #   | Name                                                          | What it checks                                                                                                    |
| --- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | `"feature 파일은 model·server·actions·client 계층 안에 있다"` | Every file under `features/` matches `^features/[a-z-]+/(model\|server\|actions\|client)/` and is not `*.test.*`. |
| 2   | `"actions 파일은 \"use server\" 로 시작한다"`                 | The first statement of every `features/*/actions/*` file, after comments, is `"use server";`.                     |
| 3   | `"server 파일은 server-only 를 import 한다"`                  | Every `features/*/server/*` file contains `import "server-only";`.                                                |
| 4   | `"model 파일에는 React/Next 지시어가 없다"`                   | No `features/*/model/*` file matches `/^\s*["']use (client\|server\|cache)["']/m`.                                |

**Fixing violations.** If lint now reports a violation, fix it by moving or splitting code into the correct layer, in the same style as the earlier tasks. Never add an exception, an `eslint-disable` or a negated glob. If a fix would change behavior, stop and report the violation instead.

**Verify:**

- typecheck, lint, test:unit (count +4), format:check, boundaries, build
- Deliberate-violation checks. Make each temporary edit, confirm lint reports it, then revert:
  1. Add `import { cache } from "react";` to `features/dashboard/model/stats-range.ts`. Expect `no-restricted-imports`.
  2. Add `fetch("/x");` to the same file. Expect `no-restricted-globals`.
  3. Add `import "@/features/dashboard/server/admin-read-service";` to `features/dashboard/client/admin-api.ts`. Expect a lint error.
  4. Add `import "@/features/dashboard/model/stats-range";` to `features/auth/model/display-name.ts`. Expect a lint error (feature graph).
  5. Add `import "@/server/env";` to `shared/utils/trim-to-null.ts`. Expect a lint error.
  6. Revert all of them and re-run lint clean.

**Commit:** `refactor(web): feature 계층·feature 의존 그래프·server-only 표시를 lint 와 정적 테스트로 강제하기`

---

### Task 111: Update the web architecture docs

**Goal.** Make the web docs describe the structure that now exists, so the next contributor follows it.

**Edit `apps/web/docs/architecture.md`.** Rewrite the stale sections. Keep the sections that are still true (Server/Client 경계, effect 규칙) unchanged.

- **계층과 소유권.** Describe the top-level table (app, features, server, shared, components, lib = shadcn `cn` only). Describe the feature layers `model`, `server`, `actions` and `client`, with one line each on what may live there. State that features hold no React components.
- **의존 방향.** Include:
  - the allowed-imports matrix (rows: app, model, server, actions, client, server platform, shared, components/lib);
  - the feature graph `auth → ∅, media → ∅, seo → media, public → media, dashboard → auth, media`;
  - how it is enforced: `eslint.config.mjs` (generated per feature × layer, parent-relative ban, package-boundary patterns kept) and `tests/unit/app-shared/architecture-layout.test.ts`.
- **데이터 읽기 / 쓰기.** Update the paths:
  - `features/public/server/public-read-service.ts`
  - `features/dashboard/server/admin-read-service.ts`
  - `features/dashboard/actions/*` (only `"use server"`)
  - `features/dashboard/server/admin-write-core.ts`
  - `features/dashboard/model/admin-write-access.ts` (pure policy) and `server/admin-write-access.ts` (`forbidden`)
  - `admin-read-error.tsx` (unchanged)
- **미디어 업로드.** Update the table paths to `features/media/client/*` and `features/media/model/weighted-upload-progress.ts`. Add `presign-upload.ts` and `presign-upload-batch.ts`.
- **새 dashboard 도메인 추가하기.** Update the table:

  | What           | Path                                              |
  | -------------- | ------------------------------------------------- |
  | 서버 읽기      | `features/dashboard/server/admin-read-service.ts` |
  | 서버 쓰기      | `features/dashboard/actions/<domain>.ts`          |
  | 클라이언트 API | `features/dashboard/client/admin-api.ts`          |
  | 순수 계산      | `features/dashboard/model/*.ts`                   |

- **`resources.ts`.** Rename the section to `admin-api.ts`. Keep the rationale and update the numbers: it now also merges `action-results` and owns the two page-view reads.
- **회귀 가드.** Add the architecture-layout test. Fix the moved path `tests/unit/features/media/cloudflare-image-loader.test.ts`, which is unchanged.

**Edit `apps/web/README.md`.**

- Fix the moved paths:
  - line ~112: `features/seo/server/og-card.tsx`
  - line ~187: `features/public/server/public-read-service.ts`
  - line ~194: `features/dashboard/server/admin-write-access.ts`
  - line ~201: `features/media/model/cloudflare-image-loader.ts`
- Line ~225: remove the "일부 `features/**/*.test.ts`" clause.
- Update the directory tree at lines ~130-145 to show the feature layers.

**Edit `apps/web/docs/search-visibility.md:5`.** Change the path to `features/seo/server/page-seo.ts`.

**Must not change.** `apps/web/PLAN.md`, root `docs/**` and `README.md` (owned elsewhere), and any source file.

**Verify:**

- format:check
- `git grep -nE "features/(dashboard/(api|services|system|generation|members|settings|stats|ui|graduation-snap)|media/(images|upload|rich-text)|public/(services|analytics|theme)|seo/(metadata|og|structured-data)|auth/profile|mcp/)|lib/observability" -- apps/web ':!apps/web/PLAN.md'` prints nothing.
- If Playwright browsers are installed, `pnpm --filter @yonyoung/web test:e2e` passes. Report it if they are not installed.

**Commit:** `docs(web): 아키텍처 문서를 feature 계층 구조와 강제 규칙에 맞게 고치기`
