import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createMaxBodySizeMiddleware } from "../app/middleware/body-size";
import { errorHandler } from "../app/middleware/errorHandler";
import type { HonoAppEnv } from "../shared/env/bindings";
import { createDataServiceMock, createTestApp } from "./test-helpers";

const MAX_BYTES = 8;

const createStreamingRequest = (
  path: string,
  body: string,
  contentLength?: string,
  method = "POST",
): Request => {
  const bytes = new TextEncoder().encode(body);
  const midpoint = Math.max(1, Math.floor(bytes.byteLength / 2));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.subarray(0, midpoint));
      controller.enqueue(bytes.subarray(midpoint));
      controller.close();
    },
  });
  const headers = new Headers({ "content-type": "text/plain" });
  if (contentLength !== undefined) {
    headers.set("content-length", contentLength);
  }

  return new Request(`https://api.example.com${path}`, {
    method,
    body: stream,
    headers,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
};

const createBodyTestApp = () => {
  const app = new Hono<HonoAppEnv>();
  app.use("*", createMaxBodySizeMiddleware(MAX_BYTES));
  app.post("/hono", async (c) => c.text(await c.req.text()));
  app.post("/raw", async (c) => c.text(await c.req.raw.text()));
  app.delete("/raw", async (c) => c.text(await c.req.raw.text()));
  app.onError(errorHandler);
  return app;
};

const expectPayloadTooLarge = async (response: Response) => {
  expect(response.status).toBe(413);
  const body = (await response.json()) as { error: { code: string } };
  expect(body.error.code).toBe("BAD_REQUEST");
};

describe("max body size middleware", () => {
  it("Content-Length가 없어도 실제 스트림이 한도를 넘으면 413을 반환한다", async () => {
    const app = createBodyTestApp();
    const request = createStreamingRequest("/hono", "123456789");

    expect(request.headers.has("content-length")).toBe(false);
    await expectPayloadTooLarge(await app.request(request));
  });

  it("Content-Length가 축소 신고되어도 실제 스트림이 한도를 넘으면 413을 반환한다", async () => {
    const app = createBodyTestApp();
    const request = createStreamingRequest("/hono", "123456789", "1");

    expect(request.headers.get("content-length")).toBe("1");
    await expectPayloadTooLarge(await app.request(request));
  });

  // workerd는 GET·DELETE 요청에 실린 본문도 그대로 넘긴다. Request 생성자는 GET 본문을 받지 않아 DELETE로 본다.
  it("본문을 싣는 메서드가 아니어도 한도를 넘으면 413을 반환한다", async () => {
    const app = createBodyTestApp();

    await expectPayloadTooLarge(
      await app.request(
        createStreamingRequest("/raw", "123456789", undefined, "DELETE"),
      ),
    );
    await expectPayloadTooLarge(
      await app.request(
        createStreamingRequest("/raw", "123456789", "9", "DELETE"),
      ),
    );
    const allowed = await app.request(
      createStreamingRequest("/raw", "12345678", undefined, "DELETE"),
    );
    expect(await allowed.text()).toBe("12345678");
  });

  it("허용된 스트림은 Hono 본문 helper에서 그대로 소비할 수 있다", async () => {
    const app = createBodyTestApp();
    const request = createStreamingRequest("/hono", "12345678");

    const response = await app.request(request);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("12345678");
  });

  it("허용된 스트림은 원본 Request에서도 그대로 소비할 수 있다", async () => {
    const app = createBodyTestApp();
    const request = createStreamingRequest("/raw", "12345678", "1");

    const response = await app.request(request);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("12345678");
  });
});

describe("인증 라우트 본문 한도", () => {
  const oversizedAuthBody = JSON.stringify({
    redirect_uris: ["https://client.example/callback"],
    client_name: "x".repeat(100 * 1024),
  });

  it("익명으로 열려 있는 /api/auth/* 는 64KB를 넘는 본문을 받지 않는다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock(),
    });

    const response = await app.request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedAuthBody,
    });

    await expectPayloadTooLarge(response);
  });

  it("클라이언트 등록은 16KB를 넘는 본문을 받지 않는다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock(),
    });

    const response = await app.request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        redirect_uris: ["https://client.example/callback"],
        client_name: "x".repeat(20 * 1024),
      }),
    });

    await expectPayloadTooLarge(response);
  });

  it("다른 /api/* 라우트의 5MB 한도는 그대로다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock(),
    });

    const response = await app.request("/api/activities", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedAuthBody,
    });

    expect(response.status).not.toBe(413);
  });
});
