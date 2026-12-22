import { describe, expect, it } from "vitest";
import { redactQueryParams } from "../shared/errors/queryError";

describe("redactQueryParams", () => {
  it("SQL은 남기고 바인딩 값만 지운다", () => {
    expect(
      redactQueryParams(
        "D1 error: Failed query: select 1\nfrom users\nparams: kim@example.com\n010",
      ),
    ).toBe("D1 error: Failed query: select 1\nfrom users\nparams: [REDACTED]");
  });

  it("앞의 실패에 바인딩 값이 없어도 뒤의 값을 지운다", () => {
    expect(
      redactQueryParams(
        "\nparams: a Failed query: x Failed query: y\nparams: secret",
      ),
    ).toBe("\nparams: a Failed query: x Failed query: y\nparams: [REDACTED]");
  });

  it("실패한 쿼리가 아닌 문자열은 그대로 둔다", () => {
    expect(redactQueryParams("Failed query: select 1")).toBe(
      "Failed query: select 1",
    );
    expect(redactQueryParams("a\nparams: b")).toBe("a\nparams: b");
  });

  // 거절된 주소처럼 요청이 정하는 긴 문자열도 로그를 거친다.
  it("같은 머리말이 되풀이되는 긴 문자열도 바로 처리한다", () => {
    const value = "Failed query: ".repeat(20_000);
    const startedAt = performance.now();

    expect(redactQueryParams(value)).toBe(value);
    expect(performance.now() - startedAt).toBeLessThan(100);
  });
});
