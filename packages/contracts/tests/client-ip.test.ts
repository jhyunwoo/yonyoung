import { describe, expect, it } from "vitest";

import { toRateLimitKey } from "@yonyoung/contracts/client-ip";

describe("toRateLimitKey", () => {
  it.each(["203.0.113.7", "::ffff:203.0.113.7"])(
    "IPv4 주소 %s 는 그대로 쓴다",
    (ip) => {
      expect(toRateLimitKey(ip)).toBe(ip);
    },
  );

  it.each([
    "2001:db8:1:2:3:4:5:6",
    "2001:db8:1:2::1",
    "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff",
  ])("같은 회선(/64)의 %s 는 같은 키가 된다", (ip) => {
    expect(toRateLimitKey(ip)).toBe("2001:db8:1:2::/64");
  });

  it("회선이 다르면 키도 다르다", () => {
    expect(toRateLimitKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  });

  it("앞이나 뒤가 줄어든 주소도 0 으로 채워 묶는다", () => {
    expect(toRateLimitKey("::1")).toBe("0:0:0:0::/64");
    expect(toRateLimitKey("2001:db8::")).toBe("2001:db8:0:0::/64");
  });

  it.each(["2001:db8:1", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5::6:7:8:9"])(
    "IPv6 로 읽을 수 없는 %s 는 그대로 쓴다",
    (value) => {
      expect(toRateLimitKey(value)).toBe(value);
    },
  );
});
