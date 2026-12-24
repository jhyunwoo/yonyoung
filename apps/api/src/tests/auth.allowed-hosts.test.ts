import { describe, expect, it } from "vitest";
import { resolveAuthAllowedHosts } from "../platform/auth/better-auth";

describe("resolveAuthAllowedHosts", () => {
  it("trusted origins와 baseURL에서 허용 호스트를 중복 없이 추출한다", () => {
    expect(
      resolveAuthAllowedHosts("https://api.yonyoung.moveto.kr", [
        "https://yonyoung.yonsei.ac.kr",
        "https://api.yonyoung.moveto.kr/",
        "http://localhost:3000",
        "not-a-url",
      ]),
    ).toEqual([
      "api.yonyoung.moveto.kr",
      "yonyoung.yonsei.ac.kr",
      "localhost:3000",
    ]);
  });
});
