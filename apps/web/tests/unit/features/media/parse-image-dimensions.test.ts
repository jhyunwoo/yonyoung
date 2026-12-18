import { describe, expect, it } from "vitest";
import {
  parseImageDimensions,
  resolveImageOrientation,
} from "@/features/media/images/parse-image-dimensions";

const bytesOf = (...parts: (number[] | string)[]): Uint8Array =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? Array.from(part, (char) => char.charCodeAt(0)) : part,
    ),
  );

const u16be = (value: number) => [(value >> 8) & 0xff, value & 0xff];
const u16le = (value: number) => [value & 0xff, (value >> 8) & 0xff];
const u24le = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  (value >> 16) & 0xff,
];
const u32be = (value: number) => [
  (value >>> 24) & 0xff,
  (value >> 16) & 0xff,
  (value >> 8) & 0xff,
  value & 0xff,
];
const u32le = (value: number) => [...u32be(value)].reverse();

/** APP1(XMP) 세그먼트. EXIF 가 아니므로 방향에 영향을 주지 않아야 한다. */
const xmpApp1 = () => {
  const payload = Array.from(
    'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"/>',
    (c) => c.charCodeAt(0),
  );
  return [0xff, 0xe1, ...u16be(payload.length + 2), ...payload];
};

/** APP0(JFIF) → [APP1(EXIF)] → [추가 세그먼트] → SOF0 순서의 최소 JPEG 헤더 */
const jpeg = (
  width: number,
  height: number,
  exifOrientation?: number,
  extraSegments: number[] = [],
) => {
  const app0 = [
    0xff,
    0xe0,
    ...u16be(16),
    ...Array.from("JFIF\0", (c) => c.charCodeAt(0)),
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
  ];
  const app1 =
    exifOrientation === undefined
      ? []
      : [
          0xff,
          0xe1,
          ...u16be(34),
          ...Array.from("Exif\0\0MM\0*", (c) => c.charCodeAt(0)),
          ...u32be(8),
          ...u16be(1),
          ...u16be(0x0112),
          ...u16be(3),
          ...u32be(1),
          ...u16be(exifOrientation),
          0,
          0,
          ...u32be(0),
        ];
  const sof0 = [
    0xff,
    0xc0,
    ...u16be(17),
    8,
    ...u16be(height),
    ...u16be(width),
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ];
  return bytesOf([0xff, 0xd8], app0, app1, extraSegments, sof0, [0xff, 0xda]);
};

const png = (width: number, height: number) =>
  bytesOf(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    u32be(13),
    "IHDR",
    u32be(width),
    u32be(height),
    [8, 6, 0, 0, 0],
  );

const riff = (...chunk: (number[] | string)[]) =>
  bytesOf("RIFF", u32le(100), "WEBP", ...chunk);

describe("parseImageDimensions", () => {
  it("JPEG 의 SOF 에서 크기를 읽는다", () => {
    expect(parseImageDimensions(jpeg(2000, 3000))).toEqual({ width: 2000, height: 3000 });
  });

  it("JPEG EXIF 방향이 90°/270° 회전이면 가로·세로를 바꾼다", () => {
    expect(parseImageDimensions(jpeg(3000, 2000, 6))).toEqual({
      width: 2000,
      height: 3000,
    });
    expect(parseImageDimensions(jpeg(3000, 2000, 1))).toEqual({
      width: 3000,
      height: 2000,
    });
  });

  it("EXIF 뒤에 XMP(APP1)가 와도 EXIF 방향을 지킨다", () => {
    expect(parseImageDimensions(jpeg(3000, 2000, 6, xmpApp1()))).toEqual({
      width: 2000,
      height: 3000,
    });
  });

  it("JPEG 가 SOF 전에 잘렸으면 null (더 받아야 한다)", () => {
    const full = jpeg(2000, 3000, 1);
    expect(parseImageDimensions(full.subarray(0, 30))).toBeNull();
  });

  it("PNG 의 IHDR 에서 크기를 읽는다", () => {
    expect(parseImageDimensions(png(1500, 1000))).toEqual({ width: 1500, height: 1000 });
  });

  it("GIF 의 논리 화면 크기를 읽는다", () => {
    expect(
      parseImageDimensions(bytesOf("GIF89a", u16le(300), u16le(200), [0, 0])),
    ).toEqual({
      width: 300,
      height: 200,
    });
  });

  it("WebP VP8 · VP8L · VP8X 를 읽는다", () => {
    const vp8 = riff(
      "VP8 ",
      u32le(100),
      [0, 0, 0, 0x9d, 0x01, 0x2a],
      u16le(1200),
      u16le(800),
    );
    expect(parseImageDimensions(vp8)).toEqual({ width: 1200, height: 800 });

    const lossless = (800 - 1) | ((1200 - 1) << 14);
    const vp8l = riff("VP8L", u32le(100), [0x2f], u32le(lossless), [0, 0, 0, 0, 0]);
    expect(parseImageDimensions(vp8l)).toEqual({ width: 800, height: 1200 });

    const vp8x = riff("VP8X", u32le(10), [0, 0, 0, 0], u24le(3000 - 1), u24le(2000 - 1));
    expect(parseImageDimensions(vp8x)).toEqual({ width: 3000, height: 2000 });
  });

  it("AVIF 는 가장 넓은 ispe 를 읽고 irot 회전을 반영한다", () => {
    const ftyp = bytesOf(u32be(16), "ftyp", "avif", u32be(0));
    const ispe = (width: number, height: number) =>
      bytesOf(u32be(20), "ispe", u32be(0), u32be(width), u32be(height));
    const ipma = bytesOf(u32be(8), "ipma");
    const avif = (...boxes: Uint8Array[]) =>
      bytesOf(...[ftyp, ...boxes].map((box) => Array.from(box)));

    expect(parseImageDimensions(avif(ispe(160, 240), ispe(2000, 3000), ipma))).toEqual({
      width: 2000,
      height: 3000,
    });
    expect(
      parseImageDimensions(avif(ispe(2000, 3000), bytesOf(u32be(9), "irot", [1]), ipma)),
    ).toEqual({ width: 3000, height: 2000 });
    // 속성 상자가 아직 다 오지 않았으면 null
    expect(parseImageDimensions(avif(ispe(2000, 3000)))).toBeNull();
  });

  it("모르는 포맷이나 너무 짧은 바이트는 null", () => {
    expect(parseImageDimensions(bytesOf("<!DOCTYPE html><html>"))).toBeNull();
    expect(parseImageDimensions(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe("resolveImageOrientation", () => {
  it("가로/세로가 1.2 보다 크면 landscape, 그 밖은 portrait", () => {
    expect(resolveImageOrientation({ width: 3000, height: 2000 })).toBe("landscape");
    expect(resolveImageOrientation({ width: 1210, height: 1000 })).toBe("landscape");
    expect(resolveImageOrientation({ width: 2000, height: 3000 })).toBe("portrait");
    expect(resolveImageOrientation({ width: 1000, height: 1000 })).toBe("portrait");
    // 정사각에 가까운 가로 이미지는 3:2 틀에서 크게 잘리므로 세로 행에 둔다.
    expect(resolveImageOrientation({ width: 1200, height: 1000 })).toBe("portrait");
    expect(resolveImageOrientation({ width: 1100, height: 1000 })).toBe("portrait");
  });

  it("크기를 모르면 portrait", () => {
    expect(resolveImageOrientation(null)).toBe("portrait");
  });
});
