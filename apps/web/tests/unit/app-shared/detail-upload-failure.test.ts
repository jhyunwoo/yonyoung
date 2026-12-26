import { describe, expect, it } from "vitest";

import {
  rememberDetailUploadFailure,
  withDetailUploadFailureReason,
} from "@/app/(dashboard)/dashboard/[generationName]/_lib/detail-upload-failure";

describe("세부 사진 업로드 실패 사유", () => {
  it("추가 폼이 남긴 사유를 그 게시물의 안내 문구에만 붙인다", () => {
    expect(withDetailUploadFailureReason("안내", "post-1")).toBe("안내");

    rememberDetailUploadFailure("post-1", "용량 초과");

    expect(withDetailUploadFailureReason("안내", "post-1")).toBe(
      "안내 (사유: 용량 초과)",
    );
    expect(withDetailUploadFailureReason("안내", "post-2")).toBe("안내");
    expect(withDetailUploadFailureReason(null, "post-1")).toBeNull();
  });
});
