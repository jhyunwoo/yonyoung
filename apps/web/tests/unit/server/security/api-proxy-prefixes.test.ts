import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { API_PROXY_ALLOWED_PREFIXES } from "@/server/security/api-proxy-prefixes";

const collectTypeScriptFiles = (relativeDirectory: string): string[] => {
  const absoluteDirectory = path.join(process.cwd(), relativeDirectory);

  return fs.readdirSync(absoluteDirectory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      return collectTypeScriptFiles(relativePath);
    }

    return entry.isFile() && /\.tsx?$/.test(entry.name) ? [relativePath] : [];
  });
};

const API_CLIENT_SOURCE_FILES = [
  ...collectTypeScriptFiles("features/dashboard/actions"),
  ...collectTypeScriptFiles("features/dashboard/client"),
  ...collectTypeScriptFiles("features/media/client"),
  // 공개 엔드포인트(/api/public/*)를 프록시로 부르는 브라우저 코드.
  // features/auth/client 는 통째로 넣지 않는다(auth 는 프록시가 막는 prefix 다).
  ...collectTypeScriptFiles("features/public/client"),
  "app/_components/page-view-tracker.tsx",
  "shared/http/admin-request.ts",
  "features/dashboard/server/generation-fetcher.ts",
  "features/dashboard/server/admin-write-core.ts",
  "features/public/server/public-read-service.ts",
];

const API_PATH_LITERAL_PATTERN = /["'`](\/(?:api\/)?[A-Za-z0-9-]+(?:\/[^"'`\n]*)?)["'`]/g;

const extractTopLevelPrefixes = (sourceCode: string): string[] => {
  const prefixes = new Set<string>();

  for (const match of sourceCode.matchAll(API_PATH_LITERAL_PATTERN)) {
    const rawPath = match[1];
    if (!rawPath) {
      continue;
    }

    const normalizedPath = rawPath.startsWith("/api/")
      ? rawPath.slice(5)
      : rawPath.slice(1);
    if (normalizedPath === "api") {
      continue;
    }

    const [prefix] = normalizedPath.split(/[/?]/, 1);
    if (!prefix) {
      continue;
    }

    prefixes.add(prefix);
  }

  return [...prefixes];
};

describe("server/security/api-proxy-prefixes", () => {
  it("allowlists every top-level prefix used by the web API clients", () => {
    const discoveredPrefixes = new Set<string>();

    for (const relativePath of API_CLIENT_SOURCE_FILES) {
      const absolutePath = path.join(process.cwd(), relativePath);
      const sourceCode = fs.readFileSync(absolutePath, "utf8");
      for (const prefix of extractTopLevelPrefixes(sourceCode)) {
        discoveredPrefixes.add(prefix);
      }
    }

    const missingPrefixes = [...discoveredPrefixes]
      .filter(
        (prefix) =>
          !API_PROXY_ALLOWED_PREFIXES.includes(
            prefix as (typeof API_PROXY_ALLOWED_PREFIXES)[number],
          ),
      )
      .sort();

    expect(missingPrefixes).toEqual([]);
  });

  it("keeps known high-risk dashboard prefixes reachable through the proxy", () => {
    expect(API_PROXY_ALLOWED_PREFIXES).toEqual(
      expect.arrayContaining(["audit", "attachments", "recruiting"]),
    );
  });
});
