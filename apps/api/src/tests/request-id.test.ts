import { describe, expect, it } from "vitest";
import { createTestApp } from "./test-helpers";

const requestStatus = (headers: Record<string, string>) =>
  createTestApp({ actor: null }).request("/api/status", { headers });

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("요청 ID", () => {
  it("형식이 맞는 x-request-id는 그대로 이어받는다", async () => {
    const response = await requestStatus({ "x-request-id": "web-req_1.a:b" });

    expect(response.headers.get("x-request-id")).toBe("web-req_1.a:b");
  });

  it.each([
    ["너무 긴 값", "a".repeat(129)],
    ["로그를 흉내 내는 값", '{"level":"error"} fake'],
    ["마크업", "<script>alert(1)</script>"],
  ])("%s은 버리고 새 ID를 만든다", async (_label, value) => {
    const response = await requestStatus({ "x-request-id": value });

    expect(response.headers.get("x-request-id")).toMatch(UUID_PATTERN);
    expect(response.headers.get("x-correlation-id")).toMatch(UUID_PATTERN);
  });

  it("형식이 틀린 x-request-id 대신 cf-ray를 쓴다", async () => {
    const response = await requestStatus({
      "x-request-id": "bad value",
      "cf-ray": "8f1c2d3e4f5a6b7c-ICN",
    });

    expect(response.headers.get("x-request-id")).toBe("8f1c2d3e4f5a6b7c-ICN");
  });
});
