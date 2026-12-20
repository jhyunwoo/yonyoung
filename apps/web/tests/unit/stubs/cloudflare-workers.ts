// vitest(Node)에는 workerd 의 `cloudflare:workers` 모듈이 없다. 테스트가 바인딩을 바꿔 끼울 수 있게
// 빈 env 객체를 내보낸다(server/platform/worker-env.ts).
export const env: Record<string, unknown> = {};
