import { describe, expect, it } from "vitest";
import { AppError } from "../shared/errors/AppError";
import {
  RICH_TEXT_MAX_LENGTH,
  hasMeaningfulRichTextHtml,
  requireMeaningfulRichText,
  sanitizeRichTextHtml,
  stripRichTextHtmlToText,
} from "../shared/content/rich-text";

describe("rich-text sanitize helpers", () => {
  it("허용되지 않은 태그/이벤트 핸들러를 제거한다", () => {
    const sanitized = sanitizeRichTextHtml(
      `<script>alert(1)</script><p onclick="evil()">hello</p>`,
    );

    expect(sanitized).not.toContain("<script");
    expect(sanitized).not.toContain("onclick");
    expect(sanitized).toContain("<p>hello</p>");
  });

  it("링크 href/target/rel 정책을 강제한다", () => {
    const safe = sanitizeRichTextHtml(
      `<a href="https://example.com" target="_blank" rel="abc">ok</a>`,
    );
    expect(safe).toContain(`href="https://example.com"`);
    expect(safe).toContain(`target="_blank"`);
    expect(safe).toContain(`rel="noopener noreferrer nofollow"`);

    const unsafe = sanitizeRichTextHtml(
      `<a href="javascript:alert(1)" target="_self">x</a>`,
    );
    expect(unsafe).not.toContain("javascript:");
    expect(unsafe).not.toContain(`target="_self"`);
  });

  it.each([
    ["activity", sanitizeRichTextHtml],
    ["exhibition", sanitizeRichTextHtml],
  ])("%s href 값이 속성 경계를 벗어나지 못하도록 escape 한다", (_scope, sanitize) => {
    const sanitized = sanitize(
      `<a href='https://example.com" data-validation-marker="present'>link</a>`,
    );

    expect(sanitized).toBe(
      `<a href="https://example.com&quot; data-validation-marker=&quot;present">link</a>`,
    );
    expect(sanitized).not.toContain(`data-validation-marker="present"`);
  });

  it("table span 속성은 양의 정수만 허용한다", () => {
    const sanitized = sanitizeRichTextHtml(
      `<table><tr><td colspan="2" rowspan="-1">cell</td></tr></table>`,
    );

    expect(sanitized).toContain(`colspan="2"`);
    expect(sanitized).not.toContain(`rowspan="-1"`);
  });

  it("텍스트 추출 시 NBSP와 다중 공백을 정규화한다", () => {
    const text = stripRichTextHtmlToText(`<p>&nbsp;hello&nbsp;&nbsp;world</p>`);
    expect(text).toBe("hello world");
  });

  it("의미 있는 본문 존재 여부를 판별한다", () => {
    expect(hasMeaningfulRichTextHtml("<p><br/></p>")).toBe(false);
    expect(hasMeaningfulRichTextHtml("<p>내용</p>")).toBe(true);
  });

  it("의미 있는 본문은 sanitize 한 값을 돌려주고, 비어 있으면 주어진 메시지로 400을 던진다", () => {
    expect(
      requireMeaningfulRichText(
        `<p onclick="evil()">내용</p><script>x</script>`,
        "설명은 비워둘 수 없습니다.",
      ),
    ).toBe("<p>내용</p>");

    const error: unknown = (() => {
      try {
        requireMeaningfulRichText("<p><script>x</script></p>", "설명 없음");
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ httpStatus: 400, message: "설명 없음" });
  });

  // xss의 속성 파서는 공백마다 태그 전체를 다시 치환해, 막지 않으면 이 입력에 수십 초가 걸린다.
  it.each([
    ["속성이 수만 개인 태그 하나", `<a${" href".repeat(20_000)}>x</a>`],
    [
      "속성이 많은 태그 여러 개",
      `<a href="https://example.com"${" rel".repeat(99)}>x</a>`.repeat(230),
    ],
    ["따옴표로 이어 붙인 속성", `<a ${'href=""'.repeat(14_000)}>x</a>`],
    ["공백만 긴 태그", `<a${" ".repeat(99_000)}>x</a>`],
  ])("%s도 빠르게 sanitize 한다", (_name, html) => {
    const startedAt = performance.now();
    const once = sanitizeRichTextHtml(html);
    sanitizeRichTextHtml(once);

    expect(performance.now() - startedAt).toBeLessThan(2_000);
    expect(once).toContain("x</a>");
  });

  it("공백이 많은 태그는 태그만 남기고, 평범한 긴 링크는 그대로 둔다", () => {
    expect(
      sanitizeRichTextHtml(`<p${" data-x".repeat(101)}>본문</p>`),
    ).toBe("<p>본문</p>");

    const link = `<a href="https://example.com/?q=${"a".repeat(2_000)}">링크</a>`;
    expect(sanitizeRichTextHtml(link)).toBe(link);
  });

  it("너무 긴 본문은 저장하지 않는다", () => {
    const longest = `<p>${"가".repeat(RICH_TEXT_MAX_LENGTH - 7)}</p>`;
    expect(requireMeaningfulRichText(longest, "설명 없음")).toBe(longest);
    expect(() =>
      requireMeaningfulRichText(`${longest}가`, "설명 없음"),
    ).toThrow("본문이 너무 깁니다");
    // 입력은 짧아도 rel 값이 채워지며 저장할 값이 한도를 넘는다.
    expect(() =>
      requireMeaningfulRichText("<a rel>x</a>".repeat(5_000), "설명 없음"),
    ).toThrow("본문이 너무 깁니다");
  });
});
