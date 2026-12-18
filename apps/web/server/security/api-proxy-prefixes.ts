export const API_PROXY_ALLOWED_PREFIXES = [
  "activities",
  "admin",
  "attachments",
  "audit",
  "exhibitions",
  "generations",
  "graduation-snap",
  "health",
  "linktree",
  "mcp",
  "page-views",
  "public",
  "recruiting",
  "recruiting-plan",
  "site",
  "site-settings",
  "uploads",
  "users",
] as const;

export const API_PROXY_BLOCKED_PREFIXES = ["internal", "auth"] as const;
