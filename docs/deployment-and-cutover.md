# Deployment, cutover, smoke tests, and rollback

## Independent build and deployment

### Web / Dokploy / Dockerfile

Dokploy builds the root `Dockerfile` with the monorepo root as the Docker
context, so the lockfile and internal packages are available. The `FROM` line
pins Node by tag and digest (`node:24.24.0-bookworm-slim`); change the Node
version there, tag and digest together. Node's bundled Corepack installs the
pnpm version pinned in `package.json#packageManager`. Install, build and runtime
all run as the non-root `node` user (uid 1000).

The image runs these steps:

```bash
pnpm install --frozen-lockfile
pnpm turbo run build --filter=@yonyoung/web...
node node_modules/next/dist/bin/next start # in apps/web; port is $PORT or 3000
```

The Dockerfile reads its build values only from build arguments and one build
secret. Set them in the application's Environment tab in Dokploy:

- **Build Time Arguments**: `API_BASE_URL`, `NEXT_PUBLIC_SITE_URL`,
  `NEXT_PUBLIC_IMAGE_CDN_BASE_URL`, and whichever of `NEXT_PUBLIC_SENTRY_DSN`,
  `NEXT_PUBLIC_SENTRY_ENVIRONMENT`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT`,
  `SENTRY_RELEASE`, `SENTRY_ORG` and `SENTRY_PROJECT` the environment uses;
- **Build-time Secrets**: `SENTRY_AUTH_TOKEN`. Do not pass it as a build
  argument, which stays in the image history;
- **Environment Variables** (runtime): unchanged, including `API_BASE_URL` and
  `PROXY_CLIENT_IP_SECRET`.

Do not configure `apps/web` as an isolated build context. `turbo prune` is not
part of the image build: like the Nixpacks build it replaces, the image consumes
the complete workspace directly. `turbo prune` is used for the API
production-dependency audit, where a pruned graph materially improves scope.
Add a pruned Docker context only after measuring the resulting
layer/build-context improvement.

#### Switching a Dokploy application from Nixpacks

Switch the demo application (branch `dev`) first, then production.

1. In the build settings choose build type **Dockerfile**, with Dockerfile path
   `Dockerfile` and Docker context path `.`; leave the build stage empty.
2. Fill in Build Time Arguments and Build-time Secrets as listed above.
3. Keep the container port at 3000.
4. If a volume is mounted over `/app/apps/web/.next/cache`, recreate it or
   change its owner to uid 1000: the process no longer runs as root.
5. Deploy, check that `node -v` in the container prints `v24.24.0`, and run the
   smoke tests.

Both applications were switched on 2026-12-19, and `nixpacks.toml` was removed.

### API / Cloudflare

From the monorepo root:

```bash
pnpm --filter @yonyoung/api deploy:dry-run
pnpm --filter @yonyoung/api run deploy
```

pnpm executes Wrangler in `apps/api`, preserving all relative config, asset and
migration paths. The Wrangler `name` remains `yonyoung-api`; changing the npm
package name must never be confused with changing Worker identity.

### Web / Cloudflare Workers (vinext)

The web app builds with vinext and runs as the Worker `yonyoung-web`
(`apps/web/cloudflare.config.ts`). It has served production since the school
domain moved on 2026-12-21 (see "School domain cutover" below), and the branch
that held this work was merged into `dev` and `main` on 2026-12-22. Merging into
`main` deploys nothing by itself: deploy the API and the web by hand.

The root `Dockerfile` no longer works: `turbo run build` produces a vinext build
instead of `.next`, so `next start` in the image fails. On 2026-12-22 the Dokploy
applications were already gone, so Dokploy is not a rollback target any more. To
roll back, put the previous version of the Worker back
(`wrangler rollback <version id> --name yonyoung-web`).

Bindings: `ASSETS`, `CACHE_BODIES` (R2 bucket `yonyoung-web-response-store`) and
`CACHE_METADATA` (SQLite Durable Object `CacheMetadata`) for the Workers Response
Store, `CF_VERSION_METADATA`, `API` (service binding to
`yonyoung-api`, production mode only), vars `API_BASE_URL` and
`SENTRY_ENVIRONMENT`, secrets `PROXY_CLIENT_IP_SECRET` and `SENTRY_DSN`. Routes
(zone `moveto.kr`, production mode only): `yonyoung.moveto.kr/*` and
`yonyoung.yonsei.ac.kr/*`. workers.dev is off.

Build values are inlined at build time, so export them before building, with
the same values Dokploy uses: `API_BASE_URL`, `NEXT_PUBLIC_SITE_URL`
(`https://yonyoung.yonsei.ac.kr`), `NEXT_PUBLIC_IMAGE_CDN_BASE_URL`,
`NEXT_PUBLIC_IMAGE_TRANSFORM_SAME_ORIGIN=true` (images are transformed through
the site's own `/cdn-cgi/image`, so the browser opens no second connection;
leave it unset for local dev and e2e),
`NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT`,
`SENTRY_ENVIRONMENT`, `SENTRY_ORG`, `SENTRY_PROJECT`, and `SENTRY_AUTH_TOKEN`
when source maps should be uploaded. Then, in `apps/web`:

```bash
rm -rf .cloudflare/output .cloudflare/state dist
npx vinext-cloudflare deploy --warm-cache --warm-cache-target https://yonyoung.yonsei.ac.kr
```

Pages and `"use cache"` data live in the Workers Response Store
(`responseStoreAdapter({ mode: "self-contained" })` in `vite.config.ts`), inside
this Worker: no separate cache Worker to deploy. Edge copies are served from the
Workers Cache of the `ResponseStoreBinding` export. The old KV namespace
`yonyoung-web-cache` is no longer bound. Logs, invocation logs, traces and
Issues are on at 100% sampling for both Workers.
`--warm-cache` uploads the version, fills the edge cache through the production
URL and only then promotes it. This command builds with plain `vite build`, so it
does not upload Sentry source maps; to upload them, run `pnpm build` first and add
`--skip-build` (this combination was not yet tried on 2026-12-21). If
`SENTRY_AUTH_TOKEN` is exported anyway, the build writes `.map` files, but
`apps/web/public/.assetsignore` keeps them out of the uploaded assets. The old
`pnpm build && pnpm exec cf deploy --prebuilt` still deploys, but without warming.

- The first deploy of a new Worker fails with "required secrets have not been
  set": pass them once with `cf deploy --prebuilt --secrets-file <json>`.
  Later secret changes use `wrangler secret put <NAME> --name yonyoung-web`.
- `PROXY_CLIENT_IP_SECRET` must be the same value on `yonyoung-web` and
  `yonyoung-api`. It was rotated on 2026-12-20 (the Dokploy web never had it).
  To rotate, generate a new value and put it on both Workers, the API first.
- The web reads the visitor IP only from `cf-connecting-ip` and forwards it to
  the API as `x-yonyoung-client-ip` with the shared secret.
- The BFF's same-origin check compares `Origin` with `NEXT_PUBLIC_SITE_URL`, so
  on `yonyoung.moveto.kr` browser POSTs to `/api/*` return 403 and sign-in does
  not work (`BETTER_AUTH_URL` is also the school domain). Use that host for
  read-only checks; test sign-in, admin saves and uploads only after the school
  domain moves.

#### School domain cutover (Cloudflare for SaaS)

The school DNS accepts only A, CNAME and TXT, and the `yonsei.ac.kr` zone is not
on Cloudflare, so the school domain reaches the Worker as a custom hostname of
the `moveto.kr` zone:

- `yonyoung.moveto.kr`: proxied `AAAA 100::` record, the SaaS fallback origin.
- Custom hostname `yonyoung.yonsei.ac.kr` (SSL/TLS → Custom Hostnames,
  certificate by Cloudflare, default origin).

The records the school adds are in `docs/dns-change-request-yonsei.md`:
`_cf-custom-hostname` TXT (ownership pre-validation), `_acme-challenge` CNAME
(delegated DCV, renews certificates without new tokens), then the main record
changes from `A 129.154.50.184` to `CNAME yonyoung.moveto.kr`. Until the
records exist, requests for the school host that reach Cloudflare get 409.

After the main record moves:

1. The custom hostname and its certificate show Active in the dashboard.
2. `curl -sI https://yonyoung.yonsei.ac.kr/` shows `server: cloudflare`.
3. Run the production smoke tests, including sign-in, an admin save, an
   upload, and the dashboard's on-campus (165.132.) check. Campus visitors may
   now arrive over IPv6; if the on-campus check fails for them, add Yonsei's
   IPv6 prefix.
   - After an admin save, public pages served by another Cloudflare location
     can show the old content for up to about 65 seconds: the KV data cache
     reads tag invalidation markers with KV's fixed 60 s cache plus a 5 s
     per-isolate cache. Dokploy (one Node process) refreshed at once. If that
     delay is not acceptable, the tag store has to move to a strongly
     consistent store (Durable Object or D1).
4. Keep Dokploy running through the observation window.

Rollback: ask the school to set the main record back to `A 129.154.50.184`
(Dokploy). Removing the `yonyoung.yonsei.ac.kr/*` route does not help: the
fallback origin is the same Worker. Within Cloudflare, rolling back a bad
Worker version is `wrangler rollback --name yonyoung-web`.

## Deployment impact

Use the package graph, not hand-maintained package assumptions:

```bash
pnpm turbo ls --affected --output=json
pnpm turbo run build --affected --dry
```

- web source change: build/deploy web;
- API source change: dry-run/deploy API;
- contracts change: build/deploy both consumers;
- docs-only change: no application deployment.

Production deployment and remote D1 migration remain explicit, auditable
operations. No root build, CI build, or deployment command implicitly applies a
remote migration.

## External dashboard checklist

These settings cannot be inferred from Git and must be confirmed during cutover.

### Cloudflare Workers

- connect `jhyunwoo/yonyoung` and the intended production branch;
- set root directory/build context to the monorepo root;
- set deploy command to `pnpm --filter @yonyoung/api run deploy` (or make
  `apps/api` the command working directory with equivalent behavior);
- confirm Wrangler config location `apps/api/wrangler.jsonc`;
- replace any stale build token without changing the Worker;
- confirm all secrets remain set on the existing Worker;
- compare D1, KV, R2, Analytics Engine and rate-limit bindings with the config;
- confirm Worker routes and custom domains still target `yonyoung-api`;
- confirm the `PublicApi` entrypoint remains available and caching is enabled.

### Dokploy / Dockerfile

- connect `jhyunwoo/yonyoung` and the intended branch;
- set build type Dockerfile, Dockerfile path `Dockerfile`, Docker context path `.`;
- set the build arguments and the build secret listed above;
- carry forward every existing web environment variable and domain;
- preserve health checks, deployment webhook, volumes and `.next/cache` decision;
- verify the deployment trigger includes the root `Dockerfile`, `apps/web` and
  its internal dependencies.

### Pending data migration

- `0010_release_deleted_user_identities` is a data-only migration (no schema
  change). It releases the email and Google account link of users who were
  deleted before deletion started doing so, which lets those members sign in
  again as a new, unverified account. Apply it with the normal, explicit
  `pnpm db:migrate:remote` step; it is never run as a build side effect and is
  safe to re-run.

### Pending schema migration: 0020 before the API deploy, web after the API

`0020_home_hero_items` adds `site_settings.home_hero_items` (`NOT NULL DEFAULT
'[]'`, a JSON array of `{ "type": "exhibition" | "activity", "id" }` or
`{ "type": "graduation_snap" }`) for the new home hero type `custom`
(exhibitions, activities and the graduation snap mixed, rotated in order). It
moves no data: existing `latest_exhibition` / `exhibition` / `activity` /
`graduation_snap` settings keep working as they are, and a setting only becomes
`custom` when an admin saves the home hero form of the new web.

- Order: `pnpm db:migrate:remote` → deploy the API → then merge the web. The new
  API reads the new column and would fail every site settings read without it.
- Why no data migration: the web ships after the API. The old web only knows
  the four old types, so if a stored value became `custom` it would fail to
  parse the whole site settings response and fall back to
  `DEFAULT_SITE_SETTINGS` (placeholder donate account and footer contacts).
- Until the new web is live, do not set `homeHeroType: "custom"` by calling
  the API directly, for the same reason.
- Before rolling the web back to a version without `custom`, save the home
  hero as "최근 전시 (자동)" first.
- If the web goes out before the API by mistake, saving "직접 고르기" fails with
  400 (the old API rejects `custom`); nothing is stored and the public home is
  unchanged.
- Demo order: `wrangler d1 migrations apply yonyoung-db-dev --remote --env demo`
  → deploy the demo API → then push `dev` (the web deploys automatically).

### Pending schema migration: 0019 before the API deploy

`0019_home_hero_exhibition_ids` adds `site_settings.home_hero_exhibition_ids`
(`NOT NULL DEFAULT '[]'`, a JSON array of exhibition ids) and moves an existing
`home_hero_type = 'exhibition'` choice from `home_hero_target_id` into that list
(`home_hero_target_id` is now used for activities only). Apply it with
`pnpm db:migrate:remote` **before** deploying the API/web version that lets the
home hero rotate through several exhibitions — the new API reads the new column
and would fail every site settings read without it. While the old API is still
live after the migration, a saved exhibition hero reads as "no target", so the
public home shows the latest exhibition until the new version is deployed.

- Demo order: `wrangler d1 migrations apply yonyoung-db-dev --remote --env demo`
  → deploy the demo API → then push `dev` (the web deploys automatically).
- Do not save the home hero setting between the migration and the new API
  deploy. If someone did, re-run the `UPDATE` statement from 0019 after the API
  deploy.

### Pending schema migration: 0018 before the API deploy

`0018_graduation_snap_and_home_hero` creates the `graduation_snap_content`
table and adds `site_settings.home_hero_type` (`NOT NULL DEFAULT
'latest_exhibition'`) and `site_settings.home_hero_target_id` (nullable).
Apply it to remote D1 with `pnpm db:migrate:remote` **before** deploying the API
version that contains the graduation snap page and the home hero setting.

- Why the order matters: the new API reads both new `site_settings` columns. If
  it is deployed first, every site settings read fails with
  `no such column: home_hero_type`. The public site then falls back to
  `DEFAULT_SITE_SETTINGS`, so `/donate` shows the placeholder bank account and
  the footer shows the built-in default contacts instead of the saved ones;
  saving site settings and every `/api/graduation-snap` request fail too.
- Why migrating first is safe: the API that is live during the migration never
  reads the new table, and it names its `site_settings` columns explicitly, so
  the two extra columns are ignored on read. When it inserts the settings row,
  the new columns take their default (`latest_exhibition`) and `NULL`, which is
  the same as "no hero chosen". Nothing is dropped or rewritten.
- Rollback: rolling the API back after 0018 is safe for the same reason. Leave
  the migration applied; do not drop the table or columns.
- Check after the migration and before the deploy:
  `wrangler d1 migrations list yonyoung-db --remote` (from `apps/api`) no
  longer lists 0018 as pending.

### Demo environment (dev.yonyoung.moveto.kr)

The `demo` environment in `apps/api/wrangler.jsonc` deploys the Worker
`yonyoung-api-demo` (https://yonyoung-api-demo.moveto.workers.dev) for the
client demo at https://dev.yonyoung.moveto.kr. It never touches production
data:

- D1 `yonyoung-db-dev` and R2 `yonyoung-storage-dev` hold only generated data:
  made-up members, posts and statistics, with Unsplash photos. Never copy
  production rows into them. To refresh the data, see "Refresh the demo data"
  below.
- The demo web must be built without `NEXT_PUBLIC_IMAGE_CDN_BASE_URL` and
  `NEXT_PUBLIC_IMAGE_TRANSFORM_SAME_ORIGIN`, or with a custom domain bound to
  `yonyoung-storage-dev`. With the production CDN there,
  every demo photo is a 404, because the files exist only in the demo bucket.
- KV `PUBLIC_API_CACHE` uses its own namespace; cache keys have no host part.
- Secrets `BETTER_AUTH_SECRET` and `R2_PUBLIC_URL_SIGNING_SECRET` are the
  demo's own, and so is `PROXY_CLIENT_IP_SECRET` (the same value on
  `yonyoung-web-demo`): without it anyone can skip the public cache with `?fresh=1` and
  start sign-ins without a limit.
  Google sign-in and photo uploads need `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET` (with the redirect URI
  `https://dev.yonyoung.moveto.kr/api/auth/callback/google`) and R2 S3
  credentials for `yonyoung-storage-dev`, set with
  `wrangler secret put <NAME> --env demo`. They are not set, so nobody can sign
  in to the demo and its `/health` answers `unhealthy` (the upload check).
- Deploy: `pnpm --filter @yonyoung/api exec wrangler deploy --env demo --minify`.
- Web: the Worker `yonyoung-web-demo`, the `demo` mode of
  `apps/web/cloudflare.config.ts` (since 2026-12-22; Dokploy served it before).
  It calls `yonyoung-api-demo` through the service binding and has its own cache
  bucket `yonyoung-web-demo-response-store`. Deploy the API first, then in
  `apps/web`:

  ```bash
  export NODE_ENV=production SENTRY_ENVIRONMENT=demo NEXT_PUBLIC_SENTRY_ENVIRONMENT=demo
  export API_BASE_URL=https://yonyoung-api-demo.moveto.workers.dev
  export NEXT_PUBLIC_SITE_URL=https://dev.yonyoung.moveto.kr
  export NEXT_PUBLIC_SENTRY_DSN=...
  rm -rf .cloudflare/output .cloudflare/state dist
  npx vinext-cloudflare deploy --env demo
  ```

- Search engines: a build with `NEXT_PUBLIC_SITE_URL=https://dev.yonyoung.moveto.kr`
  answers every path with `X-Robots-Tag: noindex, nofollow` (`next.config.ts`).
  `robots.txt` still allows crawling on purpose: a blocked crawler never sees the
  header.
- DNS: `dev.yonyoung.moveto.kr` is a custom domain of `yonyoung-web-demo`.
  Cloudflare manages its DNS record and its certificate, which the zone's
  universal certificate does not cover (second-level subdomain).

`env.dev` stays the local development configuration (`pnpm dev`).

#### Refresh the demo data

`apps/api/scripts/demo-seed` writes `seed.sql`, `images/` and `manifest.json`
to a new folder outside the repository. It sends nothing to Cloudflare. From
`apps/api`:

1. Generate. `DEMO_SIGNING_SECRET` must equal the demo Worker's
   `R2_PUBLIC_URL_SIGNING_SECRET`; otherwise every image is a 404. Photos are
   downloaded once and reused from `--photos`.

   ```bash
   DEMO_SIGNING_SECRET=... node scripts/demo-seed/index.mjs \
     --out <new folder> --photos <cache folder>
   ```

2. Upload every file in `images/` to `yonyoung-storage-dev`. The path below
   `images/` is the object key; `manifest.json` lists each key with its content
   type.
3. Import. The file empties every data table first, so it can be applied again.

   ```bash
   wrangler d1 migrations apply yonyoung-db-dev --remote --env demo
   wrangler d1 execute yonyoung-db-dev --remote --env demo --file <new folder>/seed.sql
   ```

4. Rebuild the demo web, which otherwise keeps serving cached pages with the old
   data.
5. Sign in again. The import removes every session and account, and a new
   account starts as `unverified`, so set its `role` in D1 by hand.

Dates end at `--now` (default: the current time), so run it again when the
visitor statistics look old. When a migration adds a data table, add the table to
`scripts/demo-seed/build.mjs`; `demo-seed.runtime.test.ts` fails until then.

### Optional operational settings

These are off by default; the service behaves as before until they are set.

- **Visitor IP for rate limiting (required on every public deployment).**
  Browsers reach the API through the web BFF, so without this every visitor
  shares the web server's IP and one page-view and client-registration bucket,
  the sign-in limit is off, and anyone can skip the public cache with
  `?fresh=1`. Generate one random value (32+ characters) and
  set it as the Worker secret `PROXY_CLIENT_IP_SECRET`
  (`wrangler secret put PROXY_CLIENT_IP_SECRET`) and as the Dokploy web
  environment variable of the same name. The API only trusts the forwarded
  IP when the values match.
- **Cloudflare rate limiting rule.** The `moveto.kr` zone has one rule,
  `yonyoung API flood guard (per IP, generous)`, under Security > Security rules:
  more than 2,000 requests in 10 seconds from one IP to `/api/auth/` or
  `/api/public/` on `yonyoung.yonsei.ac.kr`, `yonyoung.moveto.kr` or
  `api.yonyoung.moveto.kr` blocks that IP for 10 seconds. It is only a guard
  against floods and must stay generous: the whole campus network can share one
  IP. It lives in the dashboard, not in this repository. The Free plan allows a
  single rule per zone and the zone serves other projects too, so keep the host
  condition when changing it.
- **R2 cleanup.** Deleting an item or replacing/removing a photo deletes the
  files that no live row references any more right after the request
  (`r2.removed_upload_cleanup.completed`). A daily cron (`17 18 * * *` UTC,
  03:17 KST) is the safety net for what that misses and for uploads that were
  never saved: with `R2_ORPHAN_SWEEP_ENABLED=true` (set in `wrangler.jsonc`) it
  deletes up to 200 unreferenced objects per run and logs
  `r2.orphan_sweep.completed`; any other value makes it a dry run. Objects
  uploaded within 7 days are always kept, and soft-deleted rows do not count as
  references. `env.dev` disables the cron because it currently shares
  production D1/R2.

### GitHub

- update branch protection to require the stable `Quality gates`,
  `E2E (Chromium)`, and `API runtime` checks after observing them on a PR;
- move/recreate repository and environment secrets for the monorepo;
- add `TURBO_TOKEN`/`TURBO_TEAM` only if remote caching is available;
- update deployment webhooks/integrations from both former repositories;
- retain the old repositories and their settings until rollback validation.

## Cutover sequence

1. Record the exact previous web/API commits, deployment settings, repository URLs and D1 migration state.
2. Validate a clean frozen-lockfile install and the complete local/CI matrix.
3. Confirm contract checks, web production build, Wrangler production dry-run, and no Drizzle migration change (the MCP release is the exception: it adds migration 0012, see the MCP deployment checklist).
4. Confirm all dashboard settings above and deploy to staging when available.
5. Smoke-test staging without unnecessary data mutation.
6. Deploy the API only if its affected graph requires it; inspect Worker logs and smoke-test it.
7. Deploy the web only if its affected graph requires it; inspect server/browser logs and smoke-test it.
8. Verify authentication/OAuth, admin authorization, uploads/R2, cache behavior, and that no D1 migration ran (except 0012 when deploying the MCP release; see the MCP deployment checklist).
9. Verify GitHub Actions from a clean PR/checkout.
10. Mark old repositories as migrated only after the observation window and rollback drill.

## Production smoke tests

Web checks: homepage, public archive/exhibition/photographer/recruiting/donate and
linktree routes, static assets, image transformations, sign-in page, BFF/auth
proxy, protected dashboard, responsive/accessibility basics, browser console and
server logs.

Auth checks: sign-in, OAuth redirect/callback, pending/unverified behavior,
session restoration, logout, protected routes, cookie flags and proxy
`Set-Cookie` behavior.

API checks: liveness/readiness according to access policy, public and
authenticated routes, environment-specific OpenAPI policy, D1 reads, a safe
authorized write only when approved, R2 access, rate limiting, public cache
isolation and logs. Avoid production data mutation when a read-only check is
sufficient.

## MCP 배포 체크리스트

1. API 원격 마이그레이션: `pnpm db:migrate:remote` (`0012_dashboard_mcp.sql`). API 배포보다 먼저 한다. `createAuth()`가 isolate마다 처음 인증 인스턴스를 만들 때 `oauth_resource`를 읽고 넣으므로, 마이그레이션 없이 배포하면 인증이 실패한다.
2. `apps/api/wrangler.jsonc` vars 확인: `MCP_RESOURCE_URL=https://api.yonyoung.moveto.kr/mcp`, `MCP_AUTH_ISSUER=https://yonyoung.yonsei.ac.kr/api/auth`.
3. Better Auth CLI는 `apps/api/src/platform/auth/auth-cli.ts`를 지정해 실행한다.
4. API 배포: `pnpm deploy:api`. 배포 전 `pnpm deploy:dry-run`으로 번들 크기를 확인한다(Workers 한도 이내).
   - `0013_drop_mcp_uploads.sql`은 업로드 기능을 뺀 API를 배포한 **뒤에** 적용한다. 이전 API는 `mcp_uploads`를 쓰므로 먼저 지우면 업로드 도구가 실패한다. `db:migrate:remote`는 남은 마이그레이션을 모두 적용하므로, `0012`가 이미 적용된 환경에서는 1번을 건너뛰고 API 배포 뒤에 실행한다.
5. 웹 배포: `/.well-known/oauth-authorization-server/api/auth`가 200과 `issuer: https://yonyoung.yonsei.ac.kr/api/auth`를 돌려주는지 확인한다.
6. 스모크:
   - `curl -i https://api.yonyoung.moveto.kr/.well-known/oauth-protected-resource/mcp` → 200, `authorization_servers`가 issuer와 같다.
   - `curl -i -X POST https://api.yonyoung.moveto.kr/mcp` → 401, `WWW-Authenticate`에 `resource_metadata` 포함.
7. 되돌리기: 웹 롤백 시 `/dashboard/mcp` 메뉴만 사라진다. `0013` 적용 뒤 API를 업로드 기능이 있던 버전으로 롤백하면 업로드 도구만 실패한다(테이블이 없음). 그 버전이 필요하면 `0012`의 `mcp_uploads` 생성문을 새 마이그레이션으로 다시 적용한다.

### 배포 후 확인

dev 또는 프로덕션 배포 뒤 부원 계정과 회장 계정으로 각각 확인한다. 결과는 PR 설명에 표로 남긴다.

| 확인                                                   | Claude | ChatGPT |
| ------------------------------------------------------ | ------ | ------- |
| 커넥터 추가 → Google 로그인 → 동의 → 연결              |        |         |
| `whoami`가 역할과 도구 수를 맞게 알려줌                |        |         |
| 부원: 삭제 도구가 보이지 않음                          |        |         |
| 회장: 활동을 만들고 받은 dashboard_url에서 사진 업로드 |        |         |
| 회장: 삭제 전에 클라이언트가 확인을 요청함             |        |         |
| `/dashboard/mcp`에서 연결 해제 → 다음 호출이 401       |        |         |

- 안내 페이지의 메뉴 이름이 실제 화면과 다르면 `apps/web/app/(dashboard)/dashboard/mcp/mcp-guide-sections.tsx` 문구를 고치고 `GUIDE_VERIFIED_ON`을 갱신한다.

## Rollback plan

Before cutover, record:

- former web and API repository URLs and exact commits;
- previous Dokploy repository/branch/root/build/start/environment/domain settings;
- previous Cloudflare repository/branch/build token/command and Worker routes;
- current Worker version/configuration and all resource bindings;
- current D1 migration list/checksum state.

Because this migration creates no database migration, rollback is application
only: restore the former Worker build/deployment at the recorded API commit,
restore Dokploy to the recorded web commit/settings, verify health and auth, and
then revert repository integrations. Never delete or rewrite the former
repositories during the rollback window.
