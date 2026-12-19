import { sanitizeRichTextHtml } from "../../shared/content/rich-text";

export const sanitizeExhibitionDescriptionField = <
  T extends { description: string },
>(
  exhibition: T,
): T => ({
  ...exhibition,
  description: sanitizeRichTextHtml(exhibition.description),
});
