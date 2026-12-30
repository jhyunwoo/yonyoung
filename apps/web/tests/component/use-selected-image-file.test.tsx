import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";

describe("useSelectedImageFile", () => {
  it("파일을 직접 넣으면 고른 것과 같고, 바꾸거나 떠날 때 objectURL을 해제한다", () => {
    let nextUrl = 0;
    const revoked = new Set<string>();
    URL.createObjectURL = () => `blob:${(nextUrl += 1)}`;
    URL.revokeObjectURL = (url) => void revoked.add(url);
    const { result, unmount } = renderHook(() => useSelectedImageFile());

    act(() => result.current.setFile(new File(["a"], "a.png")));
    expect(result.current.selectedFile?.name).toBe("a.png");
    expect(result.current.previewUrl).toBe("blob:1");

    act(() => result.current.setFile(new File(["b"], "b.png")));
    expect(result.current.previewUrl).toBe("blob:2");
    expect([...revoked]).toEqual(["blob:1"]);

    unmount();
    expect([...revoked]).toEqual(["blob:1", "blob:2"]);
  });
});
