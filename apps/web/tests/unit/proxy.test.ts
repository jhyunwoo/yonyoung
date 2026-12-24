import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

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
