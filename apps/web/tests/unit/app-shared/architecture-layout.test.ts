import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 클린 아키텍처 구조 계약. ESLint 가 잡지 못하는 경로 문자열의 정합성을 지킨다.
 */

const APP_ROOT = process.cwd();

const walk = (dir: string, filter: (file: string) => boolean): string[] => {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const resolved = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(resolved, filter));
    } else if (filter(resolved)) {
      files.push(resolved);
    }
  }
  return files;
};

describe("architecture layout", () => {
  it("테스트의 모듈 경로 문자열은 실제 파일을 가리킨다", () => {
    const specifierPattern =
      /(?:vi\.(?:mock|doMock|importActual)|import)\(\s*["'](@\/[^"']+)["']/g;
    const exists = (specifier: string): boolean => {
      const base = path.join(APP_ROOT, specifier.slice(2));
      return [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        path.join(base, "index.ts"),
        path.join(base, "index.tsx"),
      ].some((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    };

    const missing = walk(path.join(APP_ROOT, "tests"), (file) =>
      /\.tsx?$/.test(file),
    ).flatMap((file) =>
      [...fs.readFileSync(file, "utf8").matchAll(specifierPattern)]
        .map((match) => match[1])
        .filter((specifier) => !exists(specifier))
        .map((specifier) => `${path.relative(APP_ROOT, file)}: ${specifier}`),
    );

    expect(missing).toEqual([]);
  });
});
