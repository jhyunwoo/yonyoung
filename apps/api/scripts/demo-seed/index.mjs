#!/usr/bin/env node
/**
 * 데모 환경(dev.yonyoung.moveto.kr)의 D1·R2 를 채울 가짜 데이터를 만든다. 파일만 만들고 원격에는
 * 아무것도 보내지 않는다. 넣는 방법은 docs/deployment-and-cutover.md 의 "Demo environment" 에 있다.
 *
 * 사용법:
 *   DEMO_SIGNING_SECRET=... node scripts/demo-seed/index.mjs --out <빈 폴더(저장소 밖)>
 *
 * 선택 인자:
 *   --photos <폴더>        받은 사진을 두고 다시 쓸 폴더 (기본: ~/.cache/yonyoung-demo-photos.
 *                        임시 폴더는 다른 사용자가 파일을 미리 심어 둘 수 있어 쓰지 않는다)
 *   --site-origin <주소>   이미지 주소의 origin (기본: https://dev.yonyoung.moveto.kr)
 *   --now <ISO 시각>       기준 시각 (기본: 현재). 방문 통계와 승인 대기 회원이 이 시각을 따른다
 *
 * DEMO_SIGNING_SECRET 은 그 환경 Worker 의 R2_PUBLIC_URL_SIGNING_SECRET 과 같은 값이어야 한다.
 *
 * 결과: seed.sql, images/<객체 키>, manifest.json(객체 키·content-type·크기)
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildDemoSeed } from "./build.mjs";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../../..");
const DOWNLOAD_CONCURRENCY = 8;
const DOWNLOAD_MAX_ATTEMPTS = 4;

const { values: options } = parseArgs({
  options: {
    out: { type: "string" },
    photos: {
      type: "string",
      default: join(homedir(), ".cache", "yonyoung-demo-photos"),
    },
    "site-origin": {
      type: "string",
      default: "https://dev.yonyoung.moveto.kr",
    },
    now: { type: "string" },
  },
});

/** JPEG 의 SOF 구간에서 실제 픽셀 크기를 읽는다. */
const readJpegSize = (bytes) => {
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes[offset + 1];
    // SOF0 ~ SOF15 가운데 DHT(C4)·JPG(C8)·DAC(CC)는 크기를 담지 않는다.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return {
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  throw new Error("JPEG 크기를 읽지 못했다.");
};

const photoFileName = ({ id, width, height }) => `${id}-${width}x${height}.jpg`;

const downloadPhoto = async (photo, directory) => {
  const path = join(directory, photoFileName(photo));
  if (existsSync(path)) {
    return;
  }
  const url = `https://picsum.photos/id/${photo.id}/${photo.width}/${photo.height}.jpg`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      writeFileSync(path, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      if (attempt === DOWNLOAD_MAX_ATTEMPTS) {
        throw new Error(`${url} 을 받지 못했다.`, { cause: error });
      }
      await new Promise((done) => setTimeout(done, attempt * 1000));
    }
  }
};

const main = async () => {
  if (!options.out) {
    throw new Error("--out <폴더> 가 필요하다.");
  }
  const out = resolve(options.out);
  if (!relative(REPOSITORY_ROOT, out).startsWith("..")) {
    throw new Error("--out 은 저장소 밖이어야 한다.");
  }
  if (existsSync(out) && readdirSync(out).length > 0) {
    throw new Error("--out 폴더가 비어 있지 않다. 새 폴더를 지정한다.");
  }
  const now = options.now ? Date.parse(options.now) : Date.now();
  if (Number.isNaN(now)) {
    throw new Error("--now 를 시각으로 읽을 수 없다.");
  }

  const { statements, files, rowCounts } = buildDemoSeed({
    now,
    siteOrigin: new URL(options["site-origin"]).origin,
    signingSecret: process.env.DEMO_SIGNING_SECRET?.trim() ?? "",
  });

  mkdirSync(options.photos, { recursive: true, mode: 0o700 });
  const pending = [
    ...new Map(
      files
        .filter((file) => file.photo)
        .map((file) => [photoFileName(file.photo), file.photo]),
    ).values(),
  ];
  await Promise.all(
    Array.from({ length: DOWNLOAD_CONCURRENCY }, async () => {
      while (pending.length > 0) {
        await downloadPhoto(pending.pop(), options.photos);
      }
    }),
  );

  const objects = files.map((file) => {
    let body = file.body;
    if (file.photo) {
      body = readFileSync(join(options.photos, photoFileName(file.photo)));
      const { width, height } = readJpegSize(body);
      // DB 에 적은 크기가 실제 파일과 다르면 갤러리 비율이 틀어진다.
      if (width !== file.photo.width || height !== file.photo.height) {
        throw new Error(
          `${photoFileName(file.photo)} 의 실제 크기는 ${width}x${height} 이다.`,
        );
      }
    }
    const path = join(out, "images", file.key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    return { key: file.key, contentType: file.contentType, size: body.length };
  });

  writeFileSync(join(out, "seed.sql"), `${statements.join("\n")}\n`);
  writeFileSync(
    join(out, "manifest.json"),
    `${JSON.stringify({ now: new Date(now).toISOString(), objects }, null, 2)}\n`,
  );

  const totalBytes = objects.reduce((sum, object) => sum + object.size, 0);
  console.log(rowCounts);
  console.log(
    `파일 ${objects.length}개, ${(totalBytes / 1024 / 1024).toFixed(1)}MiB → ${out}`,
  );
};

await main();
