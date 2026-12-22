import { describe, expect, it } from "vitest";

import { readClientIp } from "@/server/http/client-ip-headers";

// `Headers` 는 값 앞뒤 공백을 이미 지우므로 원래 값 그대로 돌려주는 가짜로 trim 까지 확인한다.
const createHeaders = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

describe("server/http/client-ip-headers readClientIp", () => {
  it("Cloudflare 가 넣는 cf-connecting-ip 를 쓰고 앞뒤 공백을 지운다", () => {
    expect(readClientIp(createHeaders({ "cf-connecting-ip": " 203.0.113.7 " }))).toBe(
      "203.0.113.7",
    );
  });

  it("방문자가 보낸 x-real-ip·x-forwarded-for 보다 cf-connecting-ip 를 쓴다", () => {
    expect(
      readClientIp(
        createHeaders({
          "cf-connecting-ip": "203.0.113.7",
          "x-real-ip": "198.51.100.1",
          "x-forwarded-for": "198.51.100.2, 10.0.0.1",
        }),
      ),
    ).toBe("203.0.113.7");
  });

  it("cf-connecting-ip 가 없으면 x-real-ip·x-forwarded-for 로 대신하지 않고 undefined 다", () => {
    expect(
      readClientIp(
        createHeaders({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "198.51.100.2" }),
      ),
    ).toBe(undefined);
    expect(readClientIp(createHeaders({ "cf-connecting-ip": "  " }))).toBe(undefined);
  });
});
