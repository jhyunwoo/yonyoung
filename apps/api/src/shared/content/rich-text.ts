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

const SANITIZE_OPTIONS: IFilterXSSOptions = {
  whiteList: buildWhiteList(),
  stripIgnoreTag: true,
  stripIgnoreTagBody: ["script", "style", "iframe", "object", "embed"],
  css: false,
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

/** sanitize 후에도 의미 있는 내용이 남아 있어야 한다. 남으면 sanitize 한 값을 돌려준다. */
export const requireMeaningfulRichText = (
  html: string,
  message: string,
): string => {
  const sanitized = sanitizeRichTextHtml(html);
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
