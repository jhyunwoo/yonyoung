import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

import { boundaryRule } from "@yonyoung/eslint-config/base";
import {
  workerArchitectureRules,
  workerBoundaryPatterns,
} from "@yonyoung/eslint-config/worker";

// feature core(*.model/*.policy/*.service)는 프레임워크와 인프라를 import하지 않는다.
// 권위 있는 검사는 tooling/check-boundaries.mjs이고, 이 규칙은 편집기에서 먼저 알려 준다.
const coreBans = [
  {
    group: ["hono", "hono/*", "@hono/*"],
    message: "Feature core must not import Hono; keep HTTP in *.routes.ts.",
  },
  {
    group: ["drizzle-orm", "drizzle-orm/*"],
    message:
      "Feature core must not import Drizzle; keep persistence in *.repository.ts.",
  },
  {
    group: ["better-auth", "better-auth/*", "@better-auth/*"],
    message:
      "Feature core must not import Better Auth; use platform/auth from adapters.",
  },
  {
    group: ["@aws-sdk/*"],
    message:
      "Feature core must not import the AWS SDK; keep S3 access in adapters.",
  },
  {
    group: ["cloudflare:workers"],
    message:
      "Feature core must not import cloudflare:workers; keep bindings in adapters.",
  },
  {
    group: ["@modelcontextprotocol/*"],
    message:
      "Feature core must not import the MCP SDK; keep MCP plumbing in adapters.",
  },
  {
    group: ["@scalar/*"],
    message: "Feature core must not import Scalar; API docs belong to app.",
  },
  {
    group: [
      "**/platform/**",
      "**/app/**",
      "**/shared/http/**",
      "**/shared/openapi/**",
      "**/shared/env/**",
    ],
    message:
      "Feature core may import only the shared kernel, not platform, app, shared/http, shared/openapi or shared/env.",
  },
  {
    group: ["*.routes", "**/*.routes", "*.repository", "**/*.repository"],
    message: "Feature core must not import routes or repositories (adapters).",
  },
  {
    group: ["*.contract", "**/*.contract"],
    allowTypeImports: true,
    message: "Feature core may import *.contract only with `import type`.",
  },
];

export default tseslint.config(
  {
    ignores: [
      "coverage/**",
      "node_modules/**",
      ".wrangler/**",
      "worker-configuration.d.ts",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    rules: workerArchitectureRules,
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-floating-promises": [
        "error",
        { ignoreVoid: true },
      ],
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-redundant-type-constituents": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/prefer-promise-reject-errors": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/unbound-method": "off",
    },
  },
  {
    files: [
      "src/features/**/*.model.ts",
      "src/features/**/*.policy.ts",
      "src/features/**/*.service.ts",
    ],
    rules: boundaryRule([...workerBoundaryPatterns, ...coreBans]),
  },
  {
    files: ["src/app/**/*.ts", "src/features/**/*.ts", "src/shared/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // lib/openapi에서 옮겨 온 OpenAPI 문서 병합·보강 코드는 임의 JSON을 any로 다룬다.
    files: ["src/app/docs/enrich.ts", "src/app/docs/merge.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: ["src/features/**/*.ts", "src/shared/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
    },
  },
);
