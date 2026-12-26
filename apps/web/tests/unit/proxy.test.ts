import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "@/proxy";

const requestDashboard = (cookie?: string) =>
  proxy(
    new NextRequest("https://app.example.com/dashboard/members?tab=all", {
      headers: cookie ? { cookie } : {},
    }),
  );

describe("proxy 세션 쿠키 게이트", () => {
  it.each([
    "__Host-better-auth.session_token=session",
    // HTTP 로컬 개발
    "better-auth.session_token=session",
  ])("세션 쿠키(%s)가 있으면 통과시킨다", (cookie) => {
    const response = requestDashboard(cookie);

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it.each([
    undefined,
    // __Host- 로 바꾸기 전에 받은 쿠키. API가 더는 읽지 않으므로 로그인한 것이 아니다.
    "__Secure-better-auth.session_token=session",
    "__Host-better-auth.session_token=",
    "other.session_token=session",
  ])("쓸 수 있는 세션 쿠키가 없으면(%s) 로그인 화면으로 보낸다", (cookie) => {
    const response = requestDashboard(cookie);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://app.example.com/auth/sign-in?next=%2Fdashboard%2Fmembers%3Ftab%3Dall",
    );
  });
});

// vinext 는 액션 헤더가 없는 multipart POST 의 본문을 기한 없이 끝까지 읽는다.
describe("proxy 폼 POST 거절", () => {
  const post = (path: string, headers: Record<string, string>) =>
    proxy(
      new NextRequest(`https://app.example.com${path}`, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x", ...headers },
      }),
    );

  it.each([
    ["/", {}],
    ["/app/upload.php", {}],
    ["/dashboard", { cookie: "__Host-better-auth.session_token=session" }],
    // vinext 는 x-rsc-action 을 먼저 읽고, 빈 값이면 액션이 없는 것으로 본다.
    ["/", { "x-rsc-action": "", "next-action": "id" }],
  ])(
    "액션 헤더가 없는 multipart POST(%s)는 본문을 읽지 않고 404 를 준다",
    (path, headers) => {
      expect(post(path, headers).status).toBe(404);
    },
  );

  it.each(["x-rsc-action", "next-action"])(
    "%s 헤더가 있으면 대시보드 밖에서는 그대로 통과시킨다",
    (header) => {
      const response = post("/auth/profile", { [header]: "id" });

      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("location")).toBeNull();
    },
  );

  it("공개 페이지에서는 multipart 요청에만 돈다", () => {
    expect(config.matcher).toContainEqual({
      source: "/((?!api/).*)",
      has: [{ type: "header", key: "content-type", value: "multipart/form-data.*" }],
    });
    expect(config.matcher).toHaveLength(2);
  });
});
