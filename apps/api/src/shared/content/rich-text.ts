import filterXss, { type EscapeHandler, type IFilterXSSOptions } from "xss";
import { AppError } from "../errors/AppError";

const { escapeAttrValue } = filterXss as unknown as {
  escapeAttrValue: EscapeHandler;
};

const ALLOWED_TAGS = [
  "h2",
  "h3",
  "p",
  "br",
  "strong",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "a",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
] as const;

const ALLOWED_ATTRS = {
  a: ["href", "target", "rel"],
  th: ["colspan", "rowspan"],
  td: ["colspan", "rowspan"],
} as const;

const LINK_PROTOCOL_PREFIXES = ["http://", "https://", "mailto:"] as const;

const trim = (value: string): string => value.trim();

const isAllowedLink = (value: string): boolean => {
  const normalized = trim(value).toLowerCase();
  return LINK_PROTOCOL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
};

const readPositiveNumberAttribute = (value: string): string => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return "";
  }

  return String(parsed);
};

const buildWhiteList = (): Record<string, string[]> => {
  return Object.fromEntries(
    ALLOWED_TAGS.map((tag) => [
      tag,
      [...(ALLOWED_ATTRS[tag as keyof typeof ALLOWED_ATTRS] ?? [])],
    ]),
  );
};

/**
 * 저장할 수 있는 리치텍스트 HTML의 최대 길이. 목록 응답이 모든 행의 본문을 싣고 읽을 때마다
 * 다시 sanitize 하므로, 제한이 없으면 본문 한도(5MB)짜리 행 몇 개로 공개 목록이 멈춘다.
 */
export const RICH_TEXT_MAX_LENGTH = 100_000;

/**
 * xss의 속성 파서는 태그 안의 공백 하나마다 그 태그 전체를 다시 치환한다. 속성을 수만 개 넣은
 * 태그 하나(100KB)에 수십 초가 걸리므로, 공백이 이보다 많은 태그는 속성을 버리고 태그만 남긴다.
 */
const MAX_WHITESPACE_PER_TAG = 100;

const SANITIZE_OPTIONS: IFilterXSSOptions = {
  whiteList: buildWhiteList(),
  stripIgnoreTag: true,
  stripIgnoreTagBody: ["script", "style", "iframe", "object", "embed"],
  css: false,
  onTag(tag, html, { isWhite, isClosing }) {
    if (
      isWhite &&
      !isClosing &&
      (html.match(/\s/g)?.length ?? 0) > MAX_WHITESPACE_PER_TAG
    ) {
      return `<${tag}>`;
    }
  },
  safeAttrValue(tag, name, value) {
    if (tag === "a" && name === "href") {
      return isAllowedLink(value) ? escapeAttrValue(trim(value)) : "";
    }

    if (tag === "a" && name === "target") {
      return value === "_blank" ? "_blank" : "";
    }

    if (tag === "a" && name === "rel") {
      return "noopener noreferrer nofollow";
    }

    if (
      (tag === "th" || tag === "td") &&
      (name === "colspan" || name === "rowspan")
    ) {
      return readPositiveNumberAttribute(value);
    }

    return "";
  },
};

const normalizeWhitespace = (value: string): string =>
  value
    .replace(/\u00a0|&#160;|&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

export const sanitizeRichTextHtml = (rawHtml: string): string => {
  return filterXss(rawHtml, SANITIZE_OPTIONS);
};

export const stripRichTextHtmlToText = (rawHtml: string): string => {
  const sanitized = sanitizeRichTextHtml(rawHtml);
  return normalizeWhitespace(sanitized.replace(/<[^>]*>/g, " "));
};

export const hasMeaningfulRichTextHtml = (rawHtml: string): boolean => {
  return stripRichTextHtmlToText(rawHtml).length > 0;
};

const assertRichTextLength = (html: string): void => {
  if (html.length > RICH_TEXT_MAX_LENGTH) {
    throw AppError.badRequest(
      `본문이 너무 깁니다. 서식을 포함해 ${RICH_TEXT_MAX_LENGTH.toLocaleString("ko-KR")}자까지 저장할 수 있습니다.`,
    );
  }
};

/**
 * sanitize 후에도 의미 있는 내용이 남아 있어야 한다. 남으면 sanitize 한 값을 돌려준다.
 * sanitize가 rel 값을 채우며 길이를 늘릴 수 있어 저장할 값의 길이도 다시 본다.
 */
export const requireMeaningfulRichText = (
  html: string,
  message: string,
): string => {
  assertRichTextLength(html);
  const sanitized = sanitizeRichTextHtml(html);
  assertRichTextLength(sanitized);
  if (!hasMeaningfulRichTextHtml(sanitized)) {
    throw AppError.badRequest(message);
  }
  return sanitized;
};

/** `description`을 sanitize 한 사본을 돌려준다. 다른 필드는 그대로 둔다. */
export const sanitizeDescriptionField = <T extends { description: string }>(
  entity: T,
): T => ({
  ...entity,
  description: sanitizeRichTextHtml(entity.description),
});
