# 웹을 vinext로 옮겨 Cloudflare Workers에 올리기 — 설계

## 목적

Oracle Cloud의 Dokploy에서 `next start`로 돌던 웹(`apps/web`)을 vinext로 옮겨 Cloudflare Workers에
올린다. 이미 Workers에 있는 API(`yonyoung-api`)와 한 인프라로 모으고 Oracle 서버 운영을 없앤다.
학교 DNS는 CNAME·A·TXT만 등록해 주므로, Cloudflare for SaaS로 `yonyoung.yonsei.ac.kr`을
`yonyoung.moveto.kr`에 CNAME으로 붙인다.

## 목표

- 작업 브랜치 `feat/cloudflare-vinext`(dev에서 분기)에서 웹을 vinext + `@vinext/cloudflare`로 옮긴다.
- 새 Worker `yonyoung-web`. 화면·URL·인증 흐름·캐시 무효화 동작은 지금과 같다.
- 웹 서버 → API 호출은 공개 URL 대신 서비스 바인딩(`env.API`)으로 한다.
- `yonyoung.moveto.kr`이 웹을 내보내고, Cloudflare for SaaS의 폴백 오리진·CNAME 대상이 된다.
- 커스텀 호스트네임 `yonyoung.yonsei.ac.kr`을 등록하고, 학교 담당자에게 보낼 DNS 변경 요청서를 쓴다.

## 하지 않는 것

- 데모(dev.yonyoung.moveto.kr)는 Dokploy에 그대로 둔다.
- API 동작 변경(서비스 바인딩을 받기 위한 최소 변경 외).
- 학교가 CNAME을 바꾸기 전까지 Dokploy 운영 웹을 끄지 않는다.

## 실패로 보는 것

- 관리자 저장 후 공개 화면이 바로 바뀌지 않는다(`updateTag` 무효화가 다른 isolate에 안 닿음).
- 방문자 IP가 Cloudflare/웹 Worker IP 하나로 보여 API 레이트리밋이 모두에게 걸린다.
- 로그인·OAuth(MCP) 흐름이 깨진다.

## 접근 방식

- **B. 설정 그대로 유지 (선택):** `cacheComponents`, `partialPrefetching`, `instant`를 켠 채 vinext로 옮긴다.
- **A. 안정 동작 (대체):** `cacheComponents`와 `partialPrefetching`을 끄고, `'use cache'` 함수·`cacheTag`·
  `updateTag`만 KV 데이터 캐시로 유지한다.
- OpenNext는 Cloudflare가 새 앱에 vinext를 권하고, 사용자가 vinext를 지정해 제외했다.

사용자 결정: **B로 진행하고, 빌드·테스트·실제 동작에서 cacheComponents 때문에 오류가 나면 A로 돌아간다.**
A로 돌아갈 때는 그 이유(재현 방법, 오류)를 기록한다.

**판정 (2026-12-20, Task 6): B 유지.** vinext 빌드에서 e2e 전체(324건)가 통과했고, cacheComponents 때문에 난
실패는 없었다. 실패했던 것은 모두 A로 바꿔도 그대로인 vinext 동작이었다(A로 빌드해 같은 현상 확인).

- vinext는 Partial Prefetching을 구현하지 않아, 보이는 링크마다 대상 페이지를 서버에서 렌더해 미리 받는다.
  - 대시보드 사이드바 링크는 `prefetch={false}`로 바꿨다. 링크마다 레이아웃이 세션·회원 API를 다시 불렀다.
  - 아카이브 카드 프리페치를 하나로 묶는 e2e는 `test.fixme`로 두었다. vinext가 지원하면 다시 켠다.
- 하이드레이션이 Next보다 늦다. 화면이 보이자마자 누르던 e2e는 `waitForHydration`을 거친다.
- 공개 홈 초기 JS가 gzip 약 155KB에서 약 190~201KB로 늘었다(vinext 클라이언트 런타임). 예산을 230KB로 올렸다.

## 정해진 방식

- **캐시:** `'use cache'` 데이터 캐시는 `kvDataAdapter()`(KV 네임스페이스 `VINEXT_KV_CACHE`)에 둔다.
  태그 무효화가 isolate 사이에 전파되어야 한다.
- **API 연결:** 서비스 바인딩 `API` → `yonyoung-api`(기본 엔트리포인트, 내부에서 `PublicApi`로 넘긴다).
  `API_BASE_URL`은 로컬 개발·테스트용 대체 경로로만 남긴다. 클라이언트 IP 전달은 지금처럼
  `PROXY_CLIENT_IP_SECRET` 헤더로 하되, 웹이 IP를 읽는 곳은 `cf-connecting-ip`로 바꾼다.
- **이미지:** vinext는 `images.loaderFile`을 무시하므로, 지금 로더가 만드는 `/cdn-cgi/image/...`
  주소를 똑같이 만들도록 옮긴다(Cloudflare Images 바인딩 추가 비용은 쓰지 않는다).
- **OG 이미지:** `fs.readFile`로 읽던 폰트·로고를 번들 import 또는 ASSETS fetch로 바꾼다.
- **대시보드 버전 정보:** `git`·`package.json` 런타임 읽기를 빌드 시점 값으로 바꾼다.
- **보안 헤더:** 정적 파일에도 지금 헤더·Cache-Control이 붙게 한다(`_headers` 등).
- **Sentry:** `instrumentation.ts` 구성은 유지, 소스맵은 빌드 뒤 sentry-cli로 따로 올린다.
- **도메인:** `yonyoung.moveto.kr` = 프록시된 originless 레코드(`AAAA 100::`), SaaS 폴백 오리진.
  Worker 라우트 `yonyoung.moveto.kr/*`, `yonyoung.yonsei.ac.kr/*` → `yonyoung-web`. DNS·SaaS 설정은
  ego-browser로 Cloudflare 대시보드에서 바꾼다.
- **배포 전 사용자 확인:** 운영 Worker 배포, `yonyoung.moveto.kr` 레코드 변경, 시크릿 입력은
  하기 전에 사용자에게 알린다. Dokploy 시크릿 값과 Workers Paid 플랜 여부는 사용자가 준다.

## 구현자에게 남기는 것

- vinext 프로젝트 구성(`vite.config.ts`, `cloudflare.config.ts` 등)의 세부 파일 배치.
- 테스트(Vitest, Playwright e2e)를 vinext 빌드·`vite preview`/wrangler 위에서 돌리는 방법.
- turbo 파이프라인과 `Dockerfile`(Dokploy) 정리 시점 — 전환 완료 전에는 지우지 않는다.
