import { describe, expect, it } from "vitest";

import { readClientIp } from "@/server/http/client-ip-headers";

// `Headers` 는 값 앞뒤 공백을 이미 지우므로 원래 값 그대로 돌려주는 가짜로 trim 까지 확인한다.
const createHeaders = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

describe("server/http/client-ip-headers readClientIp", () => {
  it("x-real-ip 를 x-forwarded-for 보다 먼저 보고 앞뒤 공백을 지운다", () => {
    expect(
      readClientIp(
        createHeaders({
          "x-real-ip": " 165.132.1.10 ",
          "x-forwarded-for": "203.0.113.7, 165.132.1.10",
        }),
      ),
    ).toBe("165.132.1.10");
  });

  it("x-real-ip 가 없거나 공백뿐이면 x-forwarded-for 의 맨 왼쪽 값을 쓴다", () => {
    expect(
      readClientIp(createHeaders({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" })),
    ).toBe("203.0.113.7");
    expect(
      readClientIp(
        createHeaders({ "x-real-ip": "  ", "x-forwarded-for": "203.0.113.7" }),
      ),
    ).toBe("203.0.113.7");
  });

  it("cf-connecting-ip 는 읽지 않고, 읽을 헤더가 없으면 undefined 다", () => {
    expect(readClientIp(createHeaders({ "cf-connecting-ip": "165.132.1.10" }))).toBe(
      undefined,
    );
  });
});
