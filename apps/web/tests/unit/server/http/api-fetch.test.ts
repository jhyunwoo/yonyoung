import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env as workerEnv } from "cloudflare:workers";

import { apiFetch } from "@/server/http/api-fetch";

const bindingEnv = workerEnv as Record<string, unknown>;

describe("server/http/api-fetch apiFetch", () => {
  const globalFetch = vi.fn(async () => new Response("global"));

  beforeEach(() => {
    vi.stubGlobal("fetch", globalFetch);
    process.env.API_BASE_URL = "https://api.yonyoung.moveto.kr";
  });

  afterEach(() => {
    delete bindingEnv.API;
    vi.unstubAllGlobals();
    globalFetch.mockClear();
  });

  it("API 서비스 바인딩이 있으면 API 주소 요청을 바인딩으로 보낸다", async () => {
    const bindingFetch = vi.fn(async (request: Request) => {
      void request;
      return new Response("binding");
    });
    bindingEnv.API = { fetch: bindingFetch };

    const response = await apiFetch("https://api.yonyoung.moveto.kr/api/public/x?y=1", {
      method: "POST",
      headers: { "x-test": "1" },
      body: "hello",
    });

    expect(await response.text()).toBe("binding");
    expect(globalFetch).not.toHaveBeenCalled();
    expect(bindingFetch).toHaveBeenCalledTimes(1);
    const [request] = bindingFetch.mock.calls[0];
    expect(request.url).toBe("https://api.yonyoung.moveto.kr/api/public/x?y=1");
    expect(request.method).toBe("POST");
    expect(request.headers.get("x-test")).toBe("1");
    expect(await request.text()).toBe("hello");
  });

  it("바인딩이 없으면(로컬·e2e) API_BASE_URL 로 전역 fetch 를 부른다", async () => {
    process.env.API_BASE_URL = "http://127.0.0.1:4010";

    await apiFetch("http://127.0.0.1:4010/api/public/x", { method: "GET" });

    expect(globalFetch).toHaveBeenCalledWith("http://127.0.0.1:4010/api/public/x", {
      method: "GET",
    });
  });

  it("API 가 아닌 주소는 바인딩이 있어도 전역 fetch 로 보낸다", async () => {
    const bindingFetch = vi.fn(async () => new Response("binding"));
    bindingEnv.API = { fetch: bindingFetch };

    await apiFetch("https://storage.yonyoung.moveto.kr/a.jpg");

    expect(bindingFetch).not.toHaveBeenCalled();
    expect(globalFetch).toHaveBeenCalledTimes(1);
  });

  it("스트림 본문(duplex: half)도 바인딩으로 전달한다", async () => {
    const bindingFetch = vi.fn(
      async (request: Request) => new Response(await request.text()),
    );
    bindingEnv.API = { fetch: bindingFetch };
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("streamed"));
        controller.close();
      },
    });

    const response = await apiFetch("https://api.yonyoung.moveto.kr/api/uploads", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);

    expect(await response.text()).toBe("streamed");
  });
});
