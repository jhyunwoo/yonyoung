# apps/web — pragmatic clean architecture: design spec

Scope: `apps/web` only (app/, features/, server/, shared/, lib/, components/, tests/ plus
the web-local config files `eslint.config.mjs`, `vitest.config.ts` and `next.config.ts`,
which only gets a path update).
`apps/api`, `packages/*` and `tooling/check-boundaries.mjs` are not touched by this plan.
They are owned by other plans, and keeping out of them avoids merge collisions.

Baseline: branch `refactor/clean-architecture` at `6436983`. All line numbers below refer to it.

---

## 1. Current state: what blocks maintainability

### 1.1 No layer rule inside a feature. Every feature has a different layout.

`features/` has 77 files. Nothing in a path says whether a file is a pure rule, server-only
code, a server action or browser code, so no lint rule can tell the layers apart.

| feature   | sub-folders today                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| auth      | `client/ model/ profile/ server/`                                                                           |
| dashboard | `actions/ api/admin-api/ generation/ graduation-snap/ members/ services/ settings/ stats/ system/ ui/` (10) |
| public    | `analytics/ model/ services/ theme/`                                                                        |
| media     | `images/ rich-text/ upload/`                                                                                |
| seo       | `metadata/ og/ structured-data/`                                                                            |
| mcp       | one 19-line file (`features/mcp/mcp-tool-groups.ts`)                                                        |

Runtimes are mixed in one folder:

- `features/public/services/` holds the server-only `public-read-service.ts:1` and the
  `"use client"` hook `use-view-counts.ts`.
- `features/media/images/` holds a browser adapter (`read-image-dimensions.ts`: createImageBitmap,
  objectURL), a server adapter (`remote-image-dimensions.ts:1-2`: server-only, next/cache) and
  pure parsers.
- `features/dashboard/generation/` holds pure rules, a `"use cache"` fetcher and a server guard
  composition.

### 1.2 Framework and infrastructure code mixed into domain rules

- `features/dashboard/actions/admin-write-access.ts:1,36`: the pure scope policy
  (`canPerformAdminWrite`) sits in the same module as `forbidden()` from `next/navigation`.
- `features/dashboard/generation/generation-options.ts:3-4`: the pure view-model
  (`DashboardGenerationOption`, `toGenerationOption`, `resolveGenerationOptionFromRouteName`)
  shares a file with `getAccessibleDashboardGenerationOptions`, which calls `serverAuthGuard`
  and the `"use cache"` fetcher. Client components import its type from this server module
  (`app/(dashboard)/_components/dashboard-shell.tsx:24`,
  `shell/dashboard-navigation.ts:14`, `shell/sidebar-content.tsx:11`).
- `features/dashboard/actions/action-input.ts:2`: this pure Zod helper imports its result type
  from the server-only `admin-write-core.ts`. The client gateway does the same
  (`features/dashboard/api/admin-api/action-results.ts:2`).
- Pure models take a type from a browser module:
  - `features/public/model/home-hero-feature.ts:6` imports `ImageDimensions` from `media/images/read-image-dimensions`.
  - `features/media/images/parse-image-dimensions.ts:13` does the same.

### 1.3 Cycles between features (inverted dependencies)

- media → dashboard: the shared upload primitive depends on the dashboard API client.
  - `features/media/upload/detail-image-sync.ts:1`
  - `detail-image-upload.ts:1-2`
  - `upload-cover-once.ts:1-4`

  They all import `features/dashboard/api/admin-api/upload(-batch)`. Meanwhile dashboard
  imports media (`dashboard/graduation-snap/graduation-snap-form.ts` imports
  `media/rich-text/rich-text`).

- auth → dashboard: `features/auth/profile/read-editable-profile-data.ts:3` imports
  `dashboard/members/user-profile`, and dashboard imports auth in 13 places.
- (home) uses the user/role display rules that live under `dashboard/members/`:
  - `display-name`, imported by 1 (home) file
  - `member-role-label`, imported by 1 (home) file
  - `user-profile`: `app/(home)/auth/pending-approval/page.tsx:11`

  These are identity rules, not dashboard rules.

### 1.4 Grab-bag and facade modules

- `shared/http/http.ts` (241 lines) holds five unrelated concerns:
  - server-side forwarded-request context (`:10-106`)
  - generic record guards (`asRecord :206`), which models import as general utilities
    (`dashboard/members/user-profile.ts:3`, `dashboard/generation/generation-options.ts:9`)
  - the browser error type `AdminApiError :152`
  - base-URL resolution `:225`
  - timeouts

  It is left as is (see §3). The one dashboard-specific browser client built on it,
  `features/dashboard/api/admin-api/http.ts` (`adminRequest`), is domain-free. The media upload
  client needs it, so it moves to `shared/http/`. That breaks the media → dashboard cycle.

- `features/dashboard/api/admin-api/resources.ts:11-53` imports every domain's server actions
  and re-binds them (`bindAdminWriteAction`). It is a facade, but it is also the seam that
  10 component tests mock (`vi.mock("@/features/dashboard/api/admin-api/resources")`), and it
  converts action results into thrown errors for client forms. It is kept as the single
  dashboard client gateway, merged with its 22-line helper `action-results.ts`. Two client
  reads bypass it today, and they also bypass the proxy-allowlist guard test:
  - `app/(dashboard)/dashboard/stats/stats-view.tsx:90-91`
  - `app/(dashboard)/_components/dashboard-page-views-client.tsx:87`
- `lib/` serves two purposes: the shadcn alias target (`lib/utils.ts`, `components.json`
  `"utils": "@/lib/utils"`) and a client/Sentry observability folder (`lib/observability/*`).
  The latter sits next to `server/observability/*`, so a newcomer cannot tell `lib/` and
  `shared/` apart.

### 1.5 Domain logic living in app/

- `app/(dashboard)/dashboard/settings/generations/generation-management-shared.ts` (190 lines)
  and `generation-management-selectors.ts` (163) are pure rules, including role filtering
  (`:166`, selectors `:41`). They are unit-tested from
  `tests/unit/features/dashboard/generation-management-selectors.test.ts`, which imports app/.
- `app/(dashboard)/_components/linktree-shared.ts` holds pure sort, find and normalize rules
  used by 8 files.
- Identical helpers are copied across files:

  | helper           | copies | locations                                                                                                                    |
  | ---------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- |
  | `isValidHttpUrl` | 4      | `linktree-create-form.tsx:25`, `linktree-item-edit-form.tsx:21`, `linktree-group-detail.tsx:41`, `attachment-manager.tsx:66` |
  | `formatFileSize` | 2      | `(home)/_components/attachment-list.tsx:10`, `(dashboard)/_components/attachment-manager.tsx:26`                             |
  | `clampProgress`  | 2      | `_components/upload-progress-bar.tsx:7`, `features/dashboard/api/admin-api/upload.ts:48`                                     |
  | `toNullableText` | 1      | `member-edit-form.tsx:36`, the same as `shared/utils/trim-to-null.ts` for string input                                       |

### 1.6 The enforcement that exists is partly ineffective

- **ESLint override bug.** `eslint.config.mjs:20-23` applies the package-boundary patterns
  (`nextArchitectureRules`: no `apps/api`, no `@yonyoung/*/src`). The layer configs at
  `:55-108` set the same rule, `no-restricted-imports`, for `shared/**`, `features/**` and
  `server/**`. In flat config the later options replace the earlier ones. As a result,
  ESLint does not check the package-boundary patterns in shared/, features/ or server/.
  `tooling/check-boundaries.mjs` still catches relative web → API imports.
- **No feature-to-feature rule and no rule between layers inside a feature.** The current
  rules are only app ← features ← shared and server ← shared.
- **Aliases only.** The rules match `@/…` specifiers. A `../../server/x` import would bypass
  them. Today there are 0 `../` imports in source, so the bypass is easy to close.
- **Fragile test mocks.** Tests are excluded from typecheck (`tsconfig.typecheck.json:4`) and
  use about 45 `vi.mock("@/…")` and `import("@/…")` path strings. After a move, a stale mock path
  is silently not applied.
- **Path-based guard tests.** These tests hard-code source paths:
  - `tests/unit/server/security/api-proxy-prefixes.test.ts:19-24`
  - the coverage `include` list in `vitest.config.ts:30-40`

  Every move must keep them in sync.

- **Inconsistent test placement.** Four tests are co-located under `features/public/**`
  (`vitest.config.ts:13`). All other tests live under `tests/`.

---

## 2. Target structure

### 2.1 Top level (unchanged names)

```
apps/web/
  app/            delivery: routes, layouts, metadata exports, route-private UI and hooks
  features/       feature modules, each split by layer (below)
  server/         server platform infrastructure (API client, env, cache tags, security, logger)
  shared/         domain-free helpers (http primitives, react hooks, utils, observability, csrf)
  components/     design system (shadcn ui, vendored bklit charts)
  lib/            shadcn alias target only (`lib/utils.ts` → `cn`)
  tests/          all tests (unit, component, e2e)
```

### 2.2 Inside a feature: four layers

```
features/<feature>/
  model/    Pure TypeScript: domain rules, view-model calculations, types, Zod parsing.
            No React, Next.js, server-only, node:*, @/server, fetch, window/document/storage.
            Pure third-party libraries (zod, xss, @yonyoung/contracts) are allowed.
  server/   Server-only code: API reads ("use cache" public reads, no-store admin reads),
            guards, server use cases, OG rendering. Every file starts with `import "server-only";`.
  actions/  `"use server"` modules only. This is the only server code that a client file may import.
  client/   Browser code: hooks, browser API adapters, client gateways (fetch through the BFF,
            Uppy uploads, the Better Auth client).
```

Features contain no React components. A component reused across routes lives in
`app/_components` (both route groups), `app/(home)/_components`, `app/(dashboard)/_components`
or `components/` (design system). That puts every visual file under app/ or components/.

Model folders are flat. File names already carry the domain (`member-*`, `stats-range`,
`insights-*`, `generation-*`).

### 2.3 Target files per feature

| feature   | model/                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | server/                                                                                                                                                      | actions/                                                                                                                                 | client/                                                                                                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| auth      | auth-shared, oauth-flow, profile-form-model, display-name†, member-role-label†, user-profile†                                                                                                                                                                                                                                                                                                                                                                               | auth-guard, auth-server, read-editable-profile-data                                                                                                          | —                                                                                                                                        | auth-actions, auth-client                                                                                                                                                                                                                       |
| media     | image-utils, cloudflare-image-loader, parse-image-dimensions (now owns `ImageDimensions`), rich-text, weighted-upload-progress (also gets `clampProgress`)                                                                                                                                                                                                                                                                                                                  | remote-image-dimensions                                                                                                                                      | —                                                                                                                                        | read-image-dimensions, image-upload-state, use-image-upload-state, use-detail-image-field, use-selected-image-file, detail-image-upload, detail-image-sync, upload-cover-once, presign-upload† (was dashboard upload.ts), presign-upload-batch† |
| dashboard | dashboard-generation-route, generation-access, generation-options (pure half), graduation-snap-form, decode-member-id, member-directory, member-role-options, member-selection, dashboard-settings-menu, home-hero-options, insights-chart-data, insights-format, stats-range, audit-display, mcp-tool-groups†, admin-write-result (new: result types), action-input, admin-write-access (pure policy), generation-management†, generation-management-selectors†, linktree† | admin-write-core, admin-write-access (assert, `forbidden`), admin-read-service, generation-fetcher, generation-options (server half), dashboard-runtime-meta | activities, attachments, exhibitions, generations, graduation-snap, linktree, mcp, recruiting, site-settings, users (all `"use server"`) | admin-api (resources and action-results merged; the single client gateway)                                                                                                                                                                      |
| public    | graduation-snap, home-hero, home-hero-feature, public-exhibition                                                                                                                                                                                                                                                                                                                                                                                                            | public-read-service, public-static-params                                                                                                                    | —                                                                                                                                        | use-view-counts, engagement-timer, visitor-identity, theme-mode                                                                                                                                                                                 |
| seo       | schema-builders                                                                                                                                                                                                                                                                                                                                                                                                                                                             | seo (Next `Metadata` builder), page-seo, og-card, og-cover-image                                                                                             | —                                                                                                                                        | —                                                                                                                                                                                                                                               |

† marks files that move in from another feature or from app/.

The other files that move:

- `features/mcp/` is removed. Its single file joins dashboard/model, the only place it is used.
- `features/media/rich-text/rich-text-content.tsx` → `app/_components/rich-text-content.tsx`
  (used by both route groups).
- `features/seo/structured-data/json-ld.tsx` → `app/_components/json-ld.tsx` (used by both groups).
- `features/dashboard/api/admin-api/http.ts` → `shared/http/admin-request.ts`.
- `lib/observability/*` → `shared/observability/*`.
- New `shared/utils/is-valid-http-url.ts` and `shared/utils/format-file-size.ts`, from the
  identical copies.

### 2.4 Dependency rule (allowed imports)

Rows import columns. ✓ = allowed, ✗ = lint error.

| from ↓ / to →       | app | f/model | f/server | f/actions | f/client | @/server | @/shared | @/shared/react | components, lib | framework pkgs¹                                         |
| ------------------- | --- | ------- | -------- | --------- | -------- | -------- | -------- | -------------- | --------------- | ------------------------------------------------------- |
| app/, root \*.ts    | ✓   | ✓       | ✓        | ✓         | ✓        | ✓        | ✓        | ✓              | ✓               | ✓                                                       |
| features/\*/model   | ✗   | ✓       | ✗        | ✗         | ✗        | ✗        | ✓²       | ✗              | ✗               | ✗                                                       |
| features/\*/server  | ✗   | ✓       | ✓        | ✗         | ✗        | ✓        | ✓        | ✗              | ✗               | ✓                                                       |
| features/\*/actions | ✗   | ✓       | ✓        | ✓         | ✗        | ✓        | ✓        | ✗              | ✗               | ✓                                                       |
| features/\*/client  | ✗   | ✓       | ✗        | ✓         | ✓        | ✗        | ✓        | ✓              | ✓               | ✓ except server-only, next/headers, next/cache, node:\* |
| server/ (platform)  | ✗   | ✗       | ✗        | ✗         | ✗        | ✓        | ✓        | ✓              | ✗               | ✓                                                       |
| shared/             | ✗   | ✗       | ✗        | ✗         | ✗        | ✗        | ✓        | ✓              | ✗               | ✓ except server-only, next/headers, next/cache          |
| components/, lib/   | ✗   | ✗       | ✗        | ✗         | ✗        | ✗        | ✓        | ✓              | ✓               | ✓                                                       |

¹ Framework packages: `react*`, `next*`, `server-only`, `client-only`, `node:*`, `better-auth*`,
`@better-auth/*`, `@uppy/*`, `@sentry/*`, `@tiptap/*`, `@dnd-kit/*`, `motion*`.

² model may not import `@/shared/observability/**` or `@/shared/http/admin-request` (side effects, fetch).

`features/*/model` also gets `no-restricted-globals` for `fetch`, `window`, `document`,
`localStorage`, `sessionStorage` and `navigator`.

**Feature dependency graph (acyclic).** A feature may import only itself and the features
listed for it:

```
auth      → (none)
media     → (none)
seo       → media
public    → media
dashboard → auth, media
```

This matches every remaining cross-feature edge once the §2.3 moves are done.

### 2.5 Enforcement

1. **`apps/web/eslint.config.mjs`**, the single source of the rule (no change to
   `packages/eslint-config` or `tooling/`):
   - A helper `restrictImports(patterns)` always prepends the package-boundary patterns
     (read from `nextArchitectureRules["no-restricted-imports"][1].patterns`) and a
     parent-relative ban (`regex: "^\\.\\.(/|$)"`). This fixes the override bug and closes the
     relative-path bypass.
   - Per feature and layer, a generated config object
     (`files: features/<f>/<layer>/**/*.{ts,tsx}`) bans the matrix ✗ cells plus the features
     outside the feature's allow-list. One generated object per file glob means no override
     clobbering.
   - Model files get `no-restricted-globals` for `fetch`, `window`, `document`,
     `localStorage`, `sessionStorage` and `navigator`.
   - `shared/`, `server/` and `components/`+`lib/` each get one config object built with the
     same helper.
2. **`tests/unit/app-shared/architecture-layout.test.ts`** (new static guard, same style as
   the existing `route-group-isolation.test.ts`) checks:
   - every file under `features/` is at `features/<feature>/<model|server|actions|client>/…`,
     and no `*.test.*` file lives under `features/`;
   - every `actions/` file starts with the `"use server"` directive;
   - every `server/` file imports `"server-only"`;
   - no `model/` file contains a `"use client"`, `"use server"` or `"use cache"` directive;
   - every `vi.mock`, `vi.doMock`, `vi.importActual` and `import("@/…")` path string in
     `tests/**` resolves to an existing file (`.ts`, `.tsx`, `/index.ts` or `/index.tsx`).
3. **Existing guards, kept in sync by each moving task:**
   - `api-proxy-prefixes.test.ts`: the source list follows the moved files, and it scans
     `features/dashboard/actions`, `features/dashboard/client` and `features/media/client`,
     plus the two read services.
   - the `vitest.config.ts` coverage `include` paths.

---

## 3. Deliberately unchanged

| Item                                                                                                                                                                     | Why it stays                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/public` and `features/dashboard` stay split by audience, not by domain (activities, exhibitions…).                                                             | The split follows a real architectural seam. Public reads are `"use cache"` and tagged; admin reads are no-store and authorized. Splitting into ~10 domain features would touch about 400 import edges and split two cohesive read services, for little gain. |
| `admin-read-service.ts` (249 lines) and `public-read-service.ts` (476 lines) stay single files.                                                                          | Each is one adapter with a single cache policy. Splitting scatters the `cacheLife`/`cacheTag` policy.                                                                                                                                                         |
| `adminResourceApi` facade.                                                                                                                                               | It is the client gateway and the mocking seam for 10 component tests. Removing it would rewrite 22 client files and 10 test mocks without changing any dependency direction. It is merged with `action-results.ts` and absorbs the two bypassing calls.       |
| Hand-rolled `fetch` in `features/auth/server/auth-guard.ts:128,161,181` and `auth-server.ts:154` instead of `honoRequest`.                                               | Their failure semantics differ: they return null on failure, run no schema parse and share one combined timeout. Consolidating them would be a behavior change.                                                                                               |
| `shared/http/http.ts` (grab-bag).                                                                                                                                        | Splitting it moves the 95%-coverage target and 14 test imports for no change in dependency direction. All of its contents are pure.                                                                                                                           |
| `server/` top-level name, vs. "platform".                                                                                                                                | It is imported in about 70 places, and `@/server/*` does not clash with `@/features/*/server/*`.                                                                                                                                                              |
| Route-private UI and hooks in `app/**/_components`, `dashboard-navigation.ts`, `use-generation-management.ts`, `resolve-initial-notice-message.ts`.                      | These are route-structure and presentation knowledge. Colocation is the Next convention. Only pure domain rules move out (§1.5).                                                                                                                              |
| God components (`graduation-snap-settings-form.tsx` 508 lines, `attachment-manager.tsx` 465, `use-generation-management.ts` 457, `home-hero-settings-form.tsx` 443).     | Splitting UI is visual and behavioral risk with thin component-test coverage. This is a candidate follow-up, not structure.                                                                                                                                   |
| Mirrored activity and exhibition forms.                                                                                                                                  | `docs/architecture.md` records the decision: the create and edit semantics differ.                                                                                                                                                                            |
| Near-duplicates (date-input helpers in `generation-management-shared.ts:19,61`, `readHistoryActionLabel` vs `formatAuditActionLabel`, local date and number formatters). | They are not provably identical. Merging them risks behavior change.                                                                                                                                                                                          |
| `components/charts/**` (vendored bklit, lint-ignored), `components.json`, `lib/utils.ts`.                                                                                | These are upstream and shadcn conventions.                                                                                                                                                                                                                    |
| `PLAN.md` (historical).                                                                                                                                                  | It is a historical record.                                                                                                                                                                                                                                    |

### Observations for the owner (not changed, and possibly bugs)

- Delete permission differs between activities and exhibitions: activities use
  `app/(dashboard)/dashboard/[generationName]/activities/[activityId]/page.tsx:37`
  (`isAdminRole`), exhibitions use `exhibitions/[id]/page.tsx:37` (`isPresidentRole`).
- `app/(dashboard)/dashboard/page.tsx:22-31` parses the client IP by hand, next to
  `server/http/client-ip-headers.ts`.
- Inline role checks are repeated in pages, e.g. `isPresidentOrVicePresidentRole ||
isMemberLikeRoleValue` in `dashboard/settings/page.tsx:14-15` and
  `_components/dashboard-shell.tsx:83-84`.

---

## 4. Risks and guards

| Risk                                                                      | Guard                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A moved module leaves stale importers.                                    | Typecheck covers app/features/server/shared. Tests are not typechecked, so each task also runs `git grep` for the old paths and the new mock-path resolution test, and the passed-test count must not change.           |
| A `vi.mock` path goes stale, so a test silently hits real code.           | Task 101 adds the mock-path guard before any move.                                                                                                                                                                      |
| Adding `server-only` breaks a client bundle.                              | `next build` in Task 110. Today no `"use client"` file imports any target server/ file (checked with the import graph).                                                                                                 |
| The `next.config.ts` `loaderFile` path.                                   | `next build` in Task 104, plus `tests/unit/features/media/cloudflare-image-loader.test.ts`.                                                                                                                             |
| `"use server"` export surface or cache-tag invalidation changes.          | Action files are only re-imported, never edited beyond imports. Covered by `domain-action-contracts.test.ts`, `tests/unit/server/cache/tags.test.ts`, `admin-write-core.test.ts`, `user-actions.test.ts` and the build. |
| Proxy allowlist coverage shrinks.                                         | `api-proxy-prefixes.test.ts` source list updated in each move task. Task 106 brings the two app-side admin reads into the scanned gateway.                                                                              |
| Coverage thresholds break in CI (`test:unit:coverage`).                   | Tasks that move a coverage-listed file update `vitest.config.ts` and run `test:unit:coverage`.                                                                                                                          |
| The four co-located public tests lose typecheck after moving to `tests/`. | This is the existing convention for all other tests. Lint with type information still runs, and the test count is checked.                                                                                              |
| A new ESLint rule silently matches nothing (bad glob or regex).           | Task 110 requires a deliberate-violation check per rule kind, reverted before commit.                                                                                                                                   |
| Visual or UI change.                                                      | Components move verbatim (two files). No JSX or CSS edits beyond import lines and one CSS comment path. e2e smoke run in the final verification.                                                                        |
| Collision with the API plan.                                              | The web plan edits only `apps/web/**`.                                                                                                                                                                                  |
