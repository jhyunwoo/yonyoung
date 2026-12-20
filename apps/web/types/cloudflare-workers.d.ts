// workerd 의 `cloudflare:workers` 모듈 중 웹이 쓰는 부분만 선언한다(server/platform/worker-env.ts).
// .cloudflare/types 의 전체 런타임 타입은 DOM·Node 타입과 겹쳐 Next 앱 타입 검사에 넣지 않는다.
declare module "cloudflare:workers" {
  export const env: Record<string, unknown>;
}
