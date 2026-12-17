/*
  대시보드에서 저장까지 하는 테스트에 붙이는 태그.

  저장이 성공하면 서버 액션이 공개 캐시 태그(public:*)를 updateTag 로 버린다. mock API 의
  namespace 는 모의 API 상태만 나누고, Next 의 캐시는 서버 프로세스 하나를 모든 테스트가 같이
  쓴다. 그래서 다른 테스트가 공개 페이지를 보는 동안 저장하면 그 페이지가 다시 렌더된다
  (Next 16.4 에서는 상세로의 첫 클라이언트 이동이 #412 로 깨진다,
  docs/performance-architecture.md). 이 태그가 붙은 테스트는 playwright.config 의 home-hero
  프로젝트에서 다른 프로젝트가 끝난 뒤 하나씩 돈다.
*/
export const PUBLIC_CACHE_WRITE = "@public-cache-write";
