import { describe, expect, it, vi } from "vitest";
import { readUploadedUsage } from "../platform/storage/uploaded-usage";

describe("readUploadedUsage", () => {
  it("키 앞부분이 같은 객체의 크기와 개수를 한 번의 목록 조회로 센다", async () => {
    const list = vi.fn(async () => ({
      objects: [{ size: 3 }, { size: 4 }],
      truncated: false,
    }));

    expect(
      await readUploadedUsage({ list } as unknown as R2Bucket, "users/a/profile/"),
    ).toEqual({ bytes: 7, objectCount: 2, complete: true });
    expect(list).toHaveBeenCalledWith({ prefix: "users/a/profile/" });
  });

  it("한 번에 다 읽지 못하면 complete가 false다", async () => {
    const list = vi.fn(async () => ({ objects: [{ size: 1 }], truncated: true }));

    expect(
      (await readUploadedUsage({ list } as unknown as R2Bucket, "users/a/profile/"))
        .complete,
    ).toBe(false);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
