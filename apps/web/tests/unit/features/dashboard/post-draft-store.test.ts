import { describe, expect, it } from "vitest";

import {
  clearPostDrafts,
  loadPostDraft,
} from "@/features/dashboard/client/post-draft-store";

// 저장·읽기 자체는 실제 IndexedDB 가 있는 tests/e2e/post-draft.spec.ts 가 확인한다.
describe("IndexedDB를 쓸 수 없는 브라우저", () => {
  it("읽기는 실패를 알린다", async () => {
    await expect(loadPostDraft("key")).rejects.toThrow();
  });

  it("모두 지우기는 실패해도 던지지 않아 로그아웃을 막지 않는다", async () => {
    await expect(clearPostDrafts()).resolves.toBeUndefined();
  });
});
