import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync(
  join(import.meta.dirname, "../../public/index.html"),
).toString("utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";

/** 상태 페이지의 스크립트를 가짜 DOM 에서 돌리고, 요소에 쓴 글자를 모두 돌려준다. */
const runPageScript = async (search: string): Promise<string[]> => {
  const elements = new Map<
    string,
    { textContent: string; dataset: Record<string, string> }
  >();
  const fetchMock = vi.fn(async () =>
    Response.json({ status: "healthy", checkedAt: "2030-01-01T00:00:00.000Z" }),
  );

  runInNewContext(script, {
    window: { location: { search } },
    document: {
      getElementById: (id: string) => {
        const element = elements.get(id) ?? { textContent: "", dataset: {} };
        elements.set(id, element);
        return element;
      },
      querySelector: () => null,
    },
    HTMLButtonElement: class {},
    URLSearchParams,
    fetch: fetchMock,
    console,
  });
  await vi.waitFor(() => {
    expect(elements.get("health-overall")?.textContent).toBe("HEALTHY");
  });

  return [...elements.values()].map((element) => element.textContent);
};

describe("API 상태 페이지", () => {
  // 링크를 만든 사람이 정한 글자가 공식 오류 문구처럼 보이면 피싱에 쓰인다.
  it("주소의 쿼리에 적힌 글자를 화면에 쓰지 않는다", async () => {
    const texts = await runPageScript(
      `?error=${encodeURIComponent("다시 로그인하세요: https://evil.example")}`,
    );

    expect(texts.join("\n")).not.toContain("evil.example");
  });
});
