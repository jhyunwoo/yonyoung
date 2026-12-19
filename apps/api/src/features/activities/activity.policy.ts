import { sanitizeRichTextHtml } from "../../shared/content/rich-text";

export const sanitizeActivityDescriptionField = <
  T extends { description: string },
>(
  activity: T,
): T => ({
  ...activity,
  description: sanitizeRichTextHtml(activity.description),
});
