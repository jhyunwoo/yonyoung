import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

import RichTextEditor from "@/app/(dashboard)/_components/rich-text-editor";

// 에디터가 다시 쓰면 모양이 달라지는 서버 HTML(표에 colgroup 이 붙는다).
const SERVER_HTML = "<table><tbody><tr><td>칸</td></tr></tbody></table>";

describe("RichTextEditor", () => {
  it("사용자가 고치지 않으면 열거나 잠갔다 풀어도 onChange를 부르지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <RichTextEditor value={SERVER_HTML} onChange={onChange} />,
    );
    await waitFor(() =>
      expect(container.querySelector(".ProseMirror")).toHaveTextContent("칸"),
    );

    rerender(<RichTextEditor value={SERVER_HTML} onChange={onChange} disabled />);
    expect(container.querySelector(".ProseMirror")).toHaveAttribute(
      "contenteditable",
      "false",
    );
    rerender(<RichTextEditor value={SERVER_HTML} onChange={onChange} />);

    expect(onChange).not.toHaveBeenCalled();
  });
});
