#!/usr/bin/env node
// IBM Plex Sans KR(SIL OFL 1.1)의 유니코드 범위 서브셋 woff2 를 node_modules 에서
// public/fonts 로 복사하고, 두 라우트 그룹이 쓸 @font-face CSS 를 만든다.
//
// 왜 벤더링하는가: next.config.ts 의 CSP 가 `font-src 'self' data:` 라서 외부
// 폰트 CDN 을 쓸 수 없다. 패키지의 split 빌드는 굵기마다 94개 청크로 나뉘어 있어,
// 브라우저는 화면에 실제로 쓰인 유니코드 범위의 청크만 내려받는다.
//
// 사용: node scripts/sync-fonts.mjs [--check]
//   --check 를 주면 파일을 쓰지 않고 드리프트만 검사한다(CI 용).

import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const PACKAGE_DIR = path.join(PROJECT_ROOT, "node_modules", "@ibm", "plex-sans-kr");
const SOURCE_DIR = path.join(PACKAGE_DIR, "fonts", "split", "woff2", "hinted");
const SOURCE_LICENSE = path.join(PACKAGE_DIR, "LICENSE.txt");
// OG 이미지(next/og, satori)는 woff2 와 unicode-range 서브셋을 읽지 못하므로, 서버가 파일로 읽을
// 전체 woff 를 굵기 둘(400·700)만 함께 싣는다 — features/seo/server/og-card.tsx.
const OG_SOURCE_DIR = path.join(PACKAGE_DIR, "fonts", "complete", "woff", "hinted");
const OG_FONT_FILES = ["IBMPlexSansKR-Regular.woff", "IBMPlexSansKR-Bold.woff"];

// 사이트에서 실제로 쓰는 굵기만 싣는다(font-normal·medium·semibold·bold, 제목 기본 700).
// 굵기를 더하면 public 에 청크 94개가 늘 뿐, 쓰지 않는 굵기는 브라우저가 받지 않는다.
const WEIGHTS = [
  { name: "Regular", weight: 400 },
  { name: "Medium", weight: 500 },
  { name: "SemiBold", weight: 600 },
  { name: "Bold", weight: 700 },
];

// woff2 와 라이선스는 정적 자산이므로 public/ 에, @font-face 선언은 소스 CSS 로 들어간다.
// globals.css 가 이 파일을 @import 하면 번들 CSS 에 인라인되어, 폰트 선언을
// 받아오기 위한 렌더 블로킹 요청이 한 번 줄어든다.
//
// 두 라우트 그룹은 root layout 과 globals.css 를 따로 가지므로(서로 import 하지 않는다 —
// tests/unit/app-shared/route-group-isolation.test.ts) 같은 선언을 그룹마다 한 벌씩 쓴다.
const TARGET_DIR = path.join(PROJECT_ROOT, "public", "fonts", "ibm-plex-sans-kr");
const TARGET_LICENSE_NAME = "LICENSE.txt";
// 그룹마다 쓰는 굵기만 선언한다. 공개 사이트는 SemiBold(600)를 쓰지 않으므로 빼서, 첫 페인트를
// 막는 공개 CSS 에서 @font-face 94개(전체의 약 1/4)를 덜어 낸다. 공개 쪽에서 600 을 쓰기
// 시작하면 여기에 더한다(빠지면 브라우저가 500 으로 그린다).
const TARGET_CSS_FILES = [
  {
    file: path.join(PROJECT_ROOT, "app", "(dashboard)", "font-faces.css"),
    weights: [400, 500, 600, 700],
  },
  {
    file: path.join(PROJECT_ROOT, "app", "(home)", "font-faces.css"),
    weights: [400, 500, 700],
  },
];

const PUBLIC_URL = "/fonts/ibm-plex-sans-kr/";

// 글꼴을 받기 전(font-display: swap)에 쓰는 시스템 대체 서체를 IBM Plex Sans KR 크기에 맞춘다.
// 그래야 글꼴이 바뀔 때 줄바꿈과 줄 높이가 크게 달라지지 않는다.
// 값은 IBMPlexSansKR-Regular 의 hhea(1085/−415, UPM 1000)와 글자 폭에서 구했다.
//   라틴: 영문 글자 빈도로 가중한 평균 폭 0.4428em ÷ Arial 0.4381em (next/font 와 같은 방식)
//   한글: '가' 폭 0.892em ÷ Apple SD Gothic Neo 0.865em. 맑은 고딕은 맞추지 않고 그대로 쓴다.
// ascent/descent-override 는 size-adjust 가 곱해지므로 그만큼 나눠 둔다.
const FALLBACK_CSS = `/* 대체 서체 — sync-fonts.mjs 의 FALLBACK_CSS 주석 참고 */
@font-face {
	font-family: "IBM Plex Sans KR Fallback";
	src: local("Arial"), local("ArialMT");
	size-adjust: 101.07%;
	ascent-override: 107.36%;
	descent-override: 41.06%;
	line-gap-override: 0%;
}
@font-face {
	font-family: "IBM Plex Sans KR Fallback";
	src: local("Apple SD Gothic Neo Regular"), local("AppleSDGothicNeo-Regular");
	unicode-range: U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7A3, U+D7B0-D7FF;
	size-adjust: 103.12%;
	ascent-override: 105.22%;
	descent-override: 40.24%;
	line-gap-override: 0%;
}
`;

const isCheckMode = process.argv.includes("--check");

const fail = (message) => {
  console.error(`[sync-fonts] ${message}`);
  process.exit(1);
};

/**
 * 패키지의 굵기별 CSS 에서 청크 파일과 unicode-range 만 뽑아 선언을 다시 쓴다.
 * local() 은 뺀다 — 기기에 설치된 다른 판본이 섞이면 화면마다 글자 모양과 폭이 달라진다.
 */
const buildFaces = (css, { name, weight }) => {
  const blocks = css.match(/@font-face\s*{[^}]*}/g) ?? [];
  return blocks.map((block) => {
    const file = block.match(/url\("([^"]+\.woff2)"\)/)?.[1];
    const unicodeRange = block.match(/unicode-range:\s*([^;}]+)/)?.[1].trim();
    const declaredWeight = Number(block.match(/font-weight:\s*(\d+)/)?.[1]);
    if (!file || !unicodeRange || declaredWeight !== weight) {
      fail(`IBMPlexSansKR-${name}.css 의 @font-face 를 해석하지 못했습니다.`);
    }
    return {
      file,
      weight,
      css: `@font-face {
	font-family: "IBM Plex Sans KR";
	font-style: normal;
	font-weight: ${weight};
	font-display: swap;
	src: url(${PUBLIC_URL}${file}) format("woff2");
	unicode-range: ${unicodeRange};
}
`,
    };
  });
};

const readDirSafe = async (dir) => {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
};

const main = async () => {
  let license;
  try {
    license = await readFile(SOURCE_LICENSE, "utf8");
  } catch {
    fail(`${SOURCE_LICENSE} 를 찾을 수 없습니다. 먼저 \`pnpm install\` 을 실행하세요.`);
  }

  const faces = [];
  for (const entry of WEIGHTS) {
    const css = await readFile(
      path.join(SOURCE_DIR, `IBMPlexSansKR-${entry.name}.css`),
      "utf8",
    );
    faces.push(...buildFaces(css, entry));
  }
  // 굵기별로 이어 붙이지 않고 청크 번호순(같은 번호 안에서는 굵기순)으로 놓는다.
  // 굵기마다 같은 unicode-range 가 되풀이되는데, 나란히 있어야 gzip 이 겹침을 잡는다
  // (gzip 은 32KB 안에서만 되풀이를 찾는다). 이 CSS 는 렌더를 막는 번들에 인라인되므로
  // 차이가 크다 — gzip 기준 약 44KB → 14KB.
  const subsetOf = (face) => Number(face.file.match(/-(\d+)\.woff2$/)[1]);
  faces.sort((a, b) => subsetOf(a) - subsetOf(b));

  const copyright = license.split("\n")[0].trim();
  const cssFor = (
    weights,
  ) => `/* 생성된 파일 — 직접 수정하지 말고 \`pnpm fonts:sync\` 를 실행하세요. */
/*
IBM Plex Sans KR — ${copyright}
This Font Software is licensed under the SIL Open Font License, Version 1.1.
See ${PUBLIC_URL}${TARGET_LICENSE_NAME}
*/
${FALLBACK_CSS}
${faces
  .filter((face) => weights.includes(face.weight))
  .map((face) => face.css)
  .join("\n")}`;

  // 복사할 파일: 청크 전부 + OG 용 woff + 라이선스(OFL 은 글꼴과 함께 배포하도록 요구한다).
  const expected = new Map([[TARGET_LICENSE_NAME, Buffer.from(license)]]);
  for (const { file } of faces) {
    expected.set(file, await readFile(path.join(SOURCE_DIR, file)));
  }
  for (const file of OG_FONT_FILES) {
    expected.set(file, await readFile(path.join(OG_SOURCE_DIR, file)));
  }

  if (isCheckMode) {
    const currentCssFiles = await Promise.all(
      TARGET_CSS_FILES.map(({ file }) => readFile(file, "utf8").catch(() => null)),
    );
    const currentFiles = await readDirSafe(TARGET_DIR);
    const sameFiles =
      currentFiles.length === expected.size &&
      (
        await Promise.all(
          [...expected].map(async ([name, buffer]) => {
            const current = await readFile(path.join(TARGET_DIR, name)).catch(() => null);
            return current !== null && current.equals(buffer);
          }),
        )
      ).every(Boolean);

    if (
      !sameFiles ||
      currentCssFiles.some(
        (css, index) => css !== cssFor(TARGET_CSS_FILES[index].weights),
      )
    ) {
      fail(
        "public/fonts/ibm-plex-sans-kr 또는 font-faces.css 가 node_modules 와 다릅니다. `pnpm fonts:sync` 를 실행하세요.",
      );
    }

    console.log("[sync-fonts] 최신 상태입니다.");
    return;
  }

  await rm(TARGET_DIR, { recursive: true, force: true });
  await mkdir(TARGET_DIR, { recursive: true });

  let totalBytes = 0;
  for (const [name, buffer] of expected) {
    totalBytes += buffer.byteLength;
    await writeFile(path.join(TARGET_DIR, name), buffer);
  }

  await Promise.all(
    TARGET_CSS_FILES.map(({ file, weights }) => writeFile(file, cssFor(weights), "utf8")),
  );

  console.log(
    `[sync-fonts] 청크 ${faces.length}개 + OG 용 woff ${OG_FONT_FILES.length}개 + 라이선스(${(totalBytes / 1024 / 1024).toFixed(1)}MB) → public/fonts/ibm-plex-sans-kr, @font-face CSS → ${TARGET_CSS_FILES.map(({ file }) => path.relative(PROJECT_ROOT, file)).join(", ")}`,
  );
};

await main();
