import { describe, expect, it } from "vitest";
import { createTestApp } from "./test-helpers";

describe("보안 헤더", () => {
  it.each([
    ["/health", "GET"],
    ["/mcp", "GET"],
    ["/.well-known/oauth-protected-resource", "GET"],
    ["/api/status", "GET"],
    ["/없는-경로", "GET"],
  ])("%s 응답에도 보안 헤더를 싣는다", async (path, method) => {
    const response = await createTestApp({ actor: null }).request(
      `https://api.example.com${path}`,
      { method },
    );

    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("strict-transport-security")).toContain(
      "max-age=31536000",
    );
  });
});
