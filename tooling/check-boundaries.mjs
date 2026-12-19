import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..");
const workspaceParents = ["apps", "packages"];
const sourceExtensions = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".ts",
  ".tsx",
]);
const ignoredDirectories = new Set([
  ".next",
  ".turbo",
  ".wrangler",
  "coverage",
  "node_modules",
  "playwright-report",
  "test-results",
]);

const isInside = (candidate, directory) => {
  const relative = path.relative(directory, candidate);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
};

const readWorkspacePackages = async () => {
  const packages = [];
  for (const parentName of workspaceParents) {
    const parent = path.join(repositoryRoot, parentName);
    for (const entry of await readdir(parent, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const root = path.join(parent, entry.name);
      const manifest = JSON.parse(
        await readFile(path.join(root, "package.json"), "utf8"),
      );
      packages.push({ manifest, name: manifest.name, root });
    }
  }
  return packages;
};

const walk = async (directory, files = []) => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) continue;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(target, files);
    else if (sourceExtensions.has(path.extname(entry.name))) files.push(target);
  }
  return files;
};

// import/export 문은 줄 시작에서만 인식하고 절에 `;`가 들어갈 수 없게 해서, 주석이나
// 앞선 문장에 걸치지 않고 match[0]이 항상 자기 문장에서 시작하게 한다.
const importExpression =
  /(?:^[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\s+from\s+)?|\bimport\s*\(|\brequire\s*\()\s*["']([^"']+)["']/gm;

const importSpecifiers = (source) => {
  const matches = [];
  for (const match of source.matchAll(importExpression)) matches.push(match[1]);
  return matches;
};

const workspacePackages = await readWorkspacePackages();
const byName = new Map(
  workspacePackages.map((workspace) => [workspace.name, workspace]),
);
const webRoot = byName.get("@yonyoung/web")?.root;
const apiRoot = byName.get("@yonyoung/api")?.root;
const contractRoot = byName.get("@yonyoung/contracts")?.root;
const errors = [];

for (const owner of workspacePackages) {
  const declared = new Set([
    ...Object.keys(owner.manifest.dependencies ?? {}),
    ...Object.keys(owner.manifest.devDependencies ?? {}),
    ...Object.keys(owner.manifest.peerDependencies ?? {}),
  ]);

  for (const file of await walk(owner.root)) {
    const source = await readFile(file, "utf8");
    for (const specifier of importSpecifiers(source)) {
      const packageName = specifier.startsWith("@yonyoung/")
        ? specifier.split("/").slice(0, 2).join("/")
        : null;
      const dependency = packageName ? byName.get(packageName) : null;

      if (
        dependency &&
        dependency.name !== owner.name &&
        !declared.has(dependency.name)
      ) {
        errors.push(
          `${path.relative(repositoryRoot, file)} imports undeclared workspace dependency ${dependency.name}`,
        );
      }

      if (dependency) {
        const exportKey =
          specifier === dependency.name
            ? "."
            : `.${specifier.slice(dependency.name.length)}`;
        if (!(exportKey in (dependency.manifest.exports ?? {}))) {
          errors.push(
            `${path.relative(repositoryRoot, file)} imports non-public export ${specifier}`,
          );
        }
      }

      const resolved = specifier.startsWith(".")
        ? path.resolve(path.dirname(file), specifier)
        : dependency?.root;
      if (!resolved) continue;

      if (
        webRoot &&
        apiRoot &&
        isInside(file, webRoot) &&
        isInside(resolved, apiRoot)
      ) {
        errors.push(
          `${path.relative(repositoryRoot, file)} crosses web -> API implementation boundary via ${specifier}`,
        );
      }
      if (
        webRoot &&
        apiRoot &&
        isInside(file, apiRoot) &&
        isInside(resolved, webRoot)
      ) {
        errors.push(
          `${path.relative(repositoryRoot, file)} crosses API -> web implementation boundary via ${specifier}`,
        );
      }
      if (
        contractRoot &&
        isInside(file, contractRoot) &&
        ((webRoot && isInside(resolved, webRoot)) ||
          (apiRoot && isInside(resolved, apiRoot)))
      ) {
        errors.push(
          `${path.relative(repositoryRoot, file)} makes contracts depend on an application via ${specifier}`,
        );
      }
    }
  }
}

// API layer pass: apps/api/src 안의 import를 파일로 풀어 계층 규칙을 검사한다.
// npm 패키지 import는 kernel과 core에서 아래 목록으로 검사한다.

// shared kernel이 import 할 수 있는 패키지. 끝이 `/*`이면 그 하위 경로 전부다.
const kernelPackages = [
  "zod",
  "xss",
  "@yonyoung/contracts",
  "@yonyoung/contracts/*",
  "node:crypto",
];
const kernelPackageExceptions = new Map([
  // DrizzleQueryError를 instanceof로 풀기만 한다.
  ["shared/errors/queryError.ts", ["drizzle-orm/errors"]],
  ["shared/observability/sentry-handler.ts", ["@sentry/cloudflare"]],
  ["shared/observability/sentry-options.ts", ["@sentry/cloudflare"]],
]);

// feature core가 import 하면 안 되는 패키지. apps/api/eslint.config.mjs의 coreBans와 같게 유지한다.
const corePackageBans = [
  "hono",
  "hono/*",
  "@hono/*",
  "drizzle-orm",
  "drizzle-orm/*",
  "better-auth",
  "better-auth/*",
  "@better-auth/*",
  "@aws-sdk/*",
  "cloudflare:workers",
  "@modelcontextprotocol/*",
  "@scalar/*",
];

const matchesPackage = (specifier, patterns) =>
  patterns.some((pattern) =>
    pattern.endsWith("/*")
      ? specifier.startsWith(pattern.slice(0, -1))
      : specifier === pattern,
  );

const apiPackageAllowed = (from, specifier) => {
  if (from.layer === "kernel")
    return matchesPackage(specifier, [
      ...kernelPackages,
      ...(kernelPackageExceptions.get(from.relative) ?? []),
    ]);
  if (from.layer === "core") return !matchesPackage(specifier, corePackageBans);
  return true;
};

const fileExists = async (candidate) => {
  try {
    return (await stat(candidate)).isFile();
  } catch {
    return false;
  }
};

const resolveRelative = async (file, specifier) => {
  const base = path.resolve(path.dirname(file), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    base.endsWith(".js") ? `${base.slice(0, -".js".length)}.ts` : null,
    path.join(base, "index.ts"),
  ];
  for (const candidate of candidates) {
    if (candidate && (await fileExists(candidate))) return candidate;
  }
  return null;
};

const coreFile =
  /^features\/[^/]+\/(?:.+\/)?[^/]+\.(?:model|policy|service)\.ts$/;

const apiLayer = (relative) => {
  const feature = relative.match(/^features\/([^/]+)\//)?.[1] ?? null;
  const basename = path.posix.basename(relative);
  let layer = "unclassified";
  if (relative === "index.ts" || relative.startsWith("app/")) layer = "app";
  else if (relative.startsWith("platform/")) layer = "platform";
  else if (
    relative.startsWith("shared/http/") ||
    relative.startsWith("shared/openapi/")
  )
    layer = "http";
  else if (relative.startsWith("shared/")) layer = "kernel";
  else if (coreFile.test(relative)) layer = "core";
  else if (feature) layer = "adapter";
  return { basename, feature, layer, relative };
};

const apiLayerAllows = (from, to, typeOnly) => {
  switch (from.layer) {
    case "app":
      return true;
    case "kernel":
      return to.layer === "kernel";
    case "http":
      return to.layer === "kernel" || to.layer === "http";
    case "platform":
      return ["kernel", "http", "platform"].includes(to.layer);
    case "core":
      if (to.layer === "kernel") return !to.relative.startsWith("shared/env/");
      if (!to.feature) return false;
      if (to.feature === from.feature) {
        if (to.layer === "core") return true;
        return to.basename.endsWith(".contract.ts") && typeOnly;
      }
      return (
        to.basename.endsWith(".model.ts") ||
        to.relative === "features/audit/audit.service.ts"
      );
    case "adapter":
      if (["kernel", "http", "platform"].includes(to.layer)) return true;
      if (!to.feature) return false;
      if (to.feature === from.feature) return true;
      return (
        to.basename.endsWith(".contract.ts") ||
        to.basename.endsWith(".model.ts") ||
        to.relative === "features/audit/audit.service.ts" ||
        (to.relative === "features/audit/audit.repository.ts" &&
          from.basename.endsWith(".repository.ts"))
      );
    default:
      return false;
  }
};

if (apiRoot) {
  const apiSource = path.join(apiRoot, "src");
  const apiTests = path.join(apiSource, "tests");
  const toRelative = (file) =>
    path.relative(apiSource, file).split(path.sep).join("/");

  for (const file of await walk(apiSource)) {
    if (isInside(file, apiTests)) continue;
    const from = apiLayer(toRelative(file));
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(importExpression)) {
      const specifier = match[1];
      if (!specifier.startsWith(".")) {
        if (!apiPackageAllowed(from, specifier)) {
          errors.push(
            `${path.relative(repositoryRoot, file)} violates API layer package rule for ${from.layer} via ${specifier}`,
          );
        }
        continue;
      }
      const target = await resolveRelative(file, specifier);
      if (!target || !isInside(target, apiSource) || isInside(target, apiTests))
        continue;
      const to = apiLayer(toRelative(target));
      const typeOnly = /^\s*import\s+type\b/.test(match[0]);
      if (!apiLayerAllows(from, to, typeOnly)) {
        errors.push(
          `${path.relative(repositoryRoot, file)} violates API layer rule ${from.layer} -> ${to.layer} via ${specifier}`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  console.error(
    `Package boundary validation failed:\n${errors.map((error) => `- ${error}`).join("\n")}`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `Package boundaries valid across ${workspacePackages.length} workspaces.`,
  );
}
