# syntax=docker/dockerfile:1

# 운영 웹(@yonyoung/web) 이미지. Dokploy 가 저장소 루트를 context 로 빌드한다.
# Node 버전은 이 줄이 정한다. 올릴 때는 태그와 digest 를 함께 바꾼다.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

# 소스맵을 올리는 sentry-cli 같은 네이티브 바이너리가 HTTPS 에 쓰는 시스템 CA.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Node 에 들어 있는 Corepack 이 package.json 의 packageManager(pnpm, sha512 고정)를 받는다.
RUN corepack enable && mkdir /app && chown node:node /app

# 설치·빌드·실행을 모두 root 가 아닌 node 사용자(uid 1000)로 한다.
USER node
WORKDIR /app
ENV CI=true \
  NEXT_TELEMETRY_DISABLED=1

COPY --chown=node:node . .
RUN pnpm install --frozen-lockfile

# 빌드에 쓰는 값. Dokploy 의 Build Time Arguments 로 넘긴다(apps/web/turbo.json 의 build env 와 같은 목록).
ARG API_BASE_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_IMAGE_CDN_BASE_URL
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT
ARG SENTRY_DSN
ARG SENTRY_ENVIRONMENT
ARG SENTRY_RELEASE
ARG SENTRY_ORG
ARG SENTRY_PROJECT

# SENTRY_AUTH_TOKEN 은 이미지에 남지 않게 Build-time Secrets 로 넘긴다. 없으면 소스맵 업로드만 건너뛴다.
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN,env=SENTRY_AUTH_TOKEN \
  pnpm turbo run build --filter=@yonyoung/web...

ENV NODE_ENV=production
WORKDIR /app/apps/web
EXPOSE 3000

# pnpm 을 거치지 않고 node 가 PID 1 로 SIGTERM 을 직접 받는다. 포트는 PORT(기본 3000).
CMD ["node", "node_modules/next/dist/bin/next", "start"]
