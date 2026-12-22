import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { resolveCorrelationId } from "@/shared/http/correlation-id";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("shared/http/correlation-id", () => {
  it("형식이 맞는 값은 그대로 이어받는다", () => {
    expect(resolveCorrelationId(" web-req_1.a:b ")).toBe("web-req_1.a:b");
  });

  it.each([null, "", "a".repeat(129), '{"level":"error"} fake', "<script>"])(
    "쓸 수 없는 값(%j)은 버리고 새 ID를 만든다",
    (value) => {
      expect(resolveCorrelationId(value)).toMatch(UUID_PATTERN);
    },
  );
});

describe("proxy", () => {
  it("형식이 틀린 추적 헤더를 응답에 되돌려 보내지 않는다", () => {
    const response = proxy(
      new NextRequest("https://app.example.com/dashboard", {
        headers: { "x-request-id": "bad value", "x-trace-id": "a".repeat(500) },
      }),
    );

    expect(response.headers.get("x-request-id")).toMatch(UUID_PATTERN);
    expect(response.headers.get("x-trace-id")).toMatch(UUID_PATTERN);
  });
});
