import { fixupConfigRules, fixupPluginRules } from "@eslint/compat";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

import { nextArchitectureRules } from "@yonyoung/eslint-config/next";

const boundaryPatterns = nextArchitectureRules["no-restricted-imports"][1].patterns;
const NO_PARENT_RELATIVE = {
  regex: "^\\.\\.(/|$)",
  message:
    "상위 경로 상대 import 대신 @/ 별칭을 쓴다. 계층 규칙이 경로 철자로 우회되지 않게 한다.",
};
const restrictImports = (patterns = []) => ({
  "no-restricted-imports": [
    "error",
    { patterns: [...boundaryPatterns, NO_PARENT_RELATIVE, ...patterns] },
  ],
});

const ban = (regex, message) => ({ regex, message });

const FEATURE_DEPENDENCIES = {
  auth: [],
  media: [],
  seo: ["media"],
  public: ["media"],
  dashboard: ["auth", "media"],
};
const FRAMEWORK =
  "^(react|react-dom|next|server-only|client-only|better-auth|motion)(/|$)|^node:|^@(better-auth|uppy|sentry|tiptap|dnd-kit)/";
const NOT_UI = ban(
  "^@/(app|components|lib)(/|$)",
  "feature 는 화면을 모른다. 조립은 app 이 한다.",
);
const NOT_REACT_HELPERS = ban(
  "^@/shared/react(/|$)",
  "React 훅은 client 계층과 app 에서만 쓴다.",
);
const FEATURE_LAYERS = {
  model: [
    NOT_UI,
    NOT_REACT_HELPERS,
    ban("^@/server(/|$)", "model 은 순수 규칙이다. 서버 플랫폼은 server 계층에서 쓴다."),
    ban(
      "^@/shared/(observability(/|$)|http/admin-request$)",
      "model 은 부수 효과가 있는 모듈을 쓰지 않는다.",
    ),
    ban("^@/features/[^/]+/(server|actions|client)(/|$)", "model 은 다른 계층을 모른다."),
    ban(FRAMEWORK, "model 은 프레임워크·런타임 API 를 import 하지 않는다."),
  ],
  server: [
    NOT_UI,
    NOT_REACT_HELPERS,
    ban(
      "^@/features/[^/]+/(actions|client)(/|$)",
      "server 는 actions/client 를 import 하지 않는다.",
    ),
  ],
  actions: [
    NOT_UI,
    NOT_REACT_HELPERS,
    ban("^@/features/[^/]+/client(/|$)", "서버 액션은 client 계층을 import 하지 않는다."),
  ],
  client: [
    ban(
      "^@/(app|server)(/|$)",
      "client 는 브라우저 번들이다. 서버 플랫폼과 라우트를 끌어오지 않는다.",
    ),
    ban(
      "^@/features/[^/]+/server(/|$)",
      "client 가 서버에 닿는 길은 actions/ 의 서버 액션뿐이다.",
    ),
    ban(
      "^(server-only|next/headers|next/cache)$|^node:",
      "client 는 서버 전용 API 를 쓰지 않는다.",
    ),
  ],
};
const featureBans = (feature) => {
  const allowed = [feature, ...FEATURE_DEPENDENCIES[feature]];
  const banned = Object.keys(FEATURE_DEPENDENCIES).filter(
    (name) => !allowed.includes(name),
  );
  return banned.length === 0
    ? []
    : [
        ban(
          `^@/features/(${banned.join("|")})(/|$)`,
          `features/${feature} 는 ${allowed.join(", ")} 만 import 할 수 있다.`,
        ),
      ];
};

const eslintConfig = defineConfig([
  // Next.js ships React rules that still call context APIs removed in ESLint 10.
  ...fixupConfigRules(nextVitals),
  ...fixupConfigRules(nextTs),
  {
    rules: {
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/purity": "error",
      "react-hooks/refs": "error",
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: restrictImports(),
  },
  // Playwright e2e 는 자체 mock-api 를 상대 경로로 import 한다(이 작업에서 e2e 는 수정하지 않는다).
  // 패키지 경계 규칙은 그대로 두고 상위 경로 금지만 뺀다.
  {
    files: ["tests/e2e/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: boundaryPatterns }],
    },
  },
  // 타입 정보를 쓰는 검사. 타입 체커가 놓치는 Promise 오용과 누락된 분기를 잡는다.
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parserOptions: {
        // 기본 tsconfig 는 tests/ 를 제외하지만 테스트 코드에도 같은 검사가 필요하다.
        project: "./tsconfig.eslint.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      "@typescript-eslint": fixupPluginRules(tseslint.plugin),
    },
    rules: {
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-floating-promises": ["error", { ignoreVoid: true }],
      "@typescript-eslint/no-misused-promises": "error",
      // default 절이 모든 나머지를 처리하는 문자열 switch 까지 강제하지는 않는다.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  // 아키텍처 의존 방향을 CI 에서 강제한다.
  //   app → features(actions·client → model, server → model) → shared
  //   server → shared
  // 코드를 먼저 올바른 위치로 옮긴 뒤 켠 규칙이라 예외 목록이 없다.
  {
    files: ["shared/**/*.ts", "shared/**/*.tsx"],
    rules: restrictImports([
      ban(
        "^@/(app|features|server|components|lib)(/|$)",
        "shared 는 도메인과 런타임 경계를 모르는 최하위 계층이다.",
      ),
      ban(
        "^(server-only|next/headers|next/cache)$",
        "shared 는 클라이언트에서도 쓰인다.",
      ),
    ]),
  },
  {
    files: ["server/**/*.ts", "server/**/*.tsx"],
    rules: restrictImports([
      ban(
        "^@/(app|features|components|lib)(/|$)",
        "server 는 요청 처리 플랫폼이다. app/features 를 import 하면 의존이 뒤집힌다.",
      ),
    ]),
  },
  {
    files: ["components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: restrictImports([
      ban("^@/(app|features|server)(/|$)", "디자인 시스템은 도메인을 모른다."),
    ]),
  },
  ...Object.keys(FEATURE_DEPENDENCIES).flatMap((feature) =>
    Object.entries(FEATURE_LAYERS).map(([layer, patterns]) => ({
      files: [`features/${feature}/${layer}/**/*.{ts,tsx}`],
      rules: restrictImports([...patterns, ...featureBans(feature)]),
    })),
  ),
  {
    files: ["features/*/model/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...[
          "fetch",
          "window",
          "document",
          "localStorage",
          "sessionStorage",
          "navigator",
        ].map((name) => ({
          name,
          message:
            "model 은 런타임 API 를 직접 쓰지 않는다. client/ 또는 server/ 로 옮긴다.",
        })),
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".cache/**",
    ".tmp/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    // bklit 레지스트리에서 가져온 차트 소스. 상류 코드 스타일을 따르므로 우리 규칙으로 검사하지 않는다.
    "components/charts/**",
    "components/shimmering-text.tsx",
  ]),
]);

export default eslintConfig;
