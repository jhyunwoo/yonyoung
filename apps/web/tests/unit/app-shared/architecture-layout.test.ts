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

  const featureFiles = walk(path.join(APP_ROOT, "features"), () => true).map((file) =>
    path.relative(APP_ROOT, file).split(path.sep).join("/"),
  );
  const layerFiles = (layer: string) =>
    featureFiles.filter((file) => new RegExp(`^features/[^/]+/${layer}/`).test(file));
  const read = (file: string) => fs.readFileSync(path.join(APP_ROOT, file), "utf8");

  it("feature 파일은 model·server·actions·client 계층 안에 있다", () => {
    // feature 목록의 원본은 eslint.config.mjs 의 FEATURE_DEPENDENCIES 다. 목록에 없는 feature 는 lint 규칙을 받지 못하므로 실패시킨다.
    const config = read("eslint.config.mjs");
    const dependencies =
      /const FEATURE_DEPENDENCIES = \{([^}]*)\}/.exec(config)?.[1] ?? "";
    const features = [...dependencies.matchAll(/^\s*([a-z-]+):/gm)].map(
      (match) => match[1],
    );
    const layerPath = new RegExp(
      `^features/(${features.join("|")})/(model|server|actions|client)/`,
    );

    expect(features.length).toBeGreaterThan(0);
    const misplaced = featureFiles.filter(
      (file) => !layerPath.test(file) || /\.test\./.test(file),
    );

    expect(misplaced).toEqual([]);
  });

  it('actions 파일은 "use server" 로 시작한다', () => {
    const firstStatement = (source: string) =>
      source.replace(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, "").split("\n", 1)[0];
    const files = layerFiles("actions");

    expect(files.length).toBeGreaterThan(0);
    expect(
      files.filter((file) => firstStatement(read(file)) !== '"use server";'),
    ).toEqual([]);
  });

  it("server 파일은 server-only 를 import 한다", () => {
    const files = layerFiles("server");

    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !/^import "server-only";$/m.test(read(file)))).toEqual(
      [],
    );
  });

  it("model 파일에는 React/Next 지시어가 없다", () => {
    const files = layerFiles("model");

    expect(files.length).toBeGreaterThan(0);
    expect(
      files.filter((file) => /^\s*["']use (client|server|cache)["']/m.test(read(file))),
    ).toEqual([]);
  });
});
