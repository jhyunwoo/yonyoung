import { describe, expect, it } from "vitest";

import { resolveInitialNoticeMessage } from "@/app/(dashboard)/dashboard/[generationName]/_lib/resolve-initial-notice-message";

describe("resolveInitialNoticeMessage", () => {
  it("세부 사진 업로드 실패로 넘어온 경우가 아니면 안내하지 않는다", async () => {
    await expect(
      resolveInitialNoticeMessage(Promise.resolve({}), "활동은"),
    ).resolves.toBe(null);
  });

  // 주소에 적힌 글자를 보여 주면 링크를 만든 사람이 관리자 화면의 안내 문구를 지어낼 수 있다.
  it("주소의 message 는 문구에 넣지 않는다", async () => {
    await expect(
      resolveInitialNoticeMessage(
        Promise.resolve({
          error: "detail-upload-failed",
          message: "https://evil.example 에서 다시 로그인하세요",
        }),
        "활동은",
      ),
    ).resolves.toBe(
      "활동은 생성되었지만 일부 세부 이미지 업로드에 실패했습니다. 이미지 업로드를 다시 시도해 주세요.",
    );
  });

  it("세부 사진 업로드에 실패했으면 다시 시도하라고 안내한다", async () => {
    await expect(
      resolveInitialNoticeMessage(
        Promise.resolve({ error: "detail-upload-failed" }),
        "전시는",
      ),
    ).resolves.toBe(
      "전시는 생성되었지만 일부 세부 이미지 업로드에 실패했습니다. 이미지 업로드를 다시 시도해 주세요.",
    );
  });
});
