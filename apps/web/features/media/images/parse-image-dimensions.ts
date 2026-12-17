/**
 * 이미지 파일 앞부분 바이트만으로 원본 픽셀 크기를 읽는 순수 파서.
 *
 * 서버가 포스터처럼 크기가 저장되지 않은 원격 이미지의 비율을 알아낼 때 쓴다
 * (`remote-image-dimensions.ts`). 디코딩하지 않고 헤더만 보므로 전체 파일을 받지 않아도 되고,
 * 의존성도 없다. 바이트가 모자라거나 모르는 포맷이면 `null`이다 — 호출 쪽은 더 받아서
 * 다시 부르거나 크기를 모르는 것으로 다룬다.
 *
 * 지원: JPEG(EXIF 회전 반영) · PNG · GIF · WebP(VP8/VP8L/VP8X) · AVIF/HEIC(ispe, irot 반영).
 * 브라우저와 Cloudflare 변환이 EXIF·irot 회전을 적용해 보여 주므로, 화면에 보이는 방향의
 * 크기를 돌려준다.
 */
import type { ImageDimensions } from "@/features/media/images/read-image-dimensions";

/** 범위 밖은 0. 길이는 각 파서가 먼저 확인하므로 실제로는 쓰이지 않는 값이다. */
const at = (bytes: Uint8Array, offset: number): number => bytes[offset] ?? 0;

const u16be = (bytes: Uint8Array, offset: number): number =>
  (at(bytes, offset) << 8) | at(bytes, offset + 1);

const u16le = (bytes: Uint8Array, offset: number): number =>
  at(bytes, offset) | (at(bytes, offset + 1) << 8);

const u24le = (bytes: Uint8Array, offset: number): number =>
  at(bytes, offset) | (at(bytes, offset + 1) << 8) | (at(bytes, offset + 2) << 16);

const u32be = (bytes: Uint8Array, offset: number): number =>
  ((at(bytes, offset) << 24) |
    (at(bytes, offset + 1) << 16) |
    (at(bytes, offset + 2) << 8) |
    at(bytes, offset + 3)) >>>
  0;

const ascii = (bytes: Uint8Array, offset: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(offset, offset + length));

const toDimensions = (width: number, height: number): ImageDimensions | null =>
  width > 0 && height > 0 ? { width, height } : null;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const parsePng = (bytes: Uint8Array): ImageDimensions | null => {
  // 시그니처(8) + IHDR 길이(4) + "IHDR"(4) + 너비(4) + 높이(4)
  if (bytes.length < 24 || ascii(bytes, 12, 4) !== "IHDR") {
    return null;
  }
  return toDimensions(u32be(bytes, 16), u32be(bytes, 20));
};

const parseGif = (bytes: Uint8Array): ImageDimensions | null =>
  bytes.length < 10 ? null : toDimensions(u16le(bytes, 6), u16le(bytes, 8));

const parseWebp = (bytes: Uint8Array): ImageDimensions | null => {
  if (bytes.length < 30) {
    return null;
  }

  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") {
    // 확장 포맷: 캔버스 크기 - 1 을 24비트 리틀 엔디언으로 둔다.
    return toDimensions(u24le(bytes, 24) + 1, u24le(bytes, 27) + 1);
  }
  if (chunk === "VP8 ") {
    // 손실 포맷: 프레임 태그(3) + 시작 코드 9d 01 2a(3) 뒤에 14비트 너비·높이.
    return toDimensions(u16le(bytes, 26) & 0x3fff, u16le(bytes, 28) & 0x3fff);
  }
  if (chunk === "VP8L" && at(bytes, 20) === 0x2f) {
    // 무손실 포맷: 시그니처 0x2f 뒤 비트열에 (너비 - 1) 14비트, (높이 - 1) 14비트.
    const b1 = at(bytes, 21);
    const b2 = at(bytes, 22);
    const b3 = at(bytes, 23);
    const b4 = at(bytes, 24);
    return toDimensions(
      1 + (((b2 & 0x3f) << 8) | b1),
      1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)),
    );
  }
  return null;
};

/**
 * EXIF(APP1) 세그먼트에서 방향 태그(0x0112)를 읽는다. 태그가 없거나 깨졌으면 1(그대로).
 * APP1 이 EXIF 가 아니면(XMP 등) `null` — 앞서 읽은 EXIF 방향을 덮어쓰지 않게 한다.
 */
const readExifOrientation = (
  bytes: Uint8Array,
  start: number,
  end: number,
): number | null => {
  // "Exif\0\0" 뒤에 TIFF 헤더가 온다.
  if (end - start < 14 || ascii(bytes, start, 6) !== "Exif\0\0") {
    return null;
  }

  const tiff = start + 6;
  const littleEndian = ascii(bytes, tiff, 2) === "II";
  const read16 = (offset: number) =>
    littleEndian ? u16le(bytes, offset) : u16be(bytes, offset);
  const read32 = (offset: number) =>
    littleEndian
      ? (u16le(bytes, offset) | (u16le(bytes, offset + 2) << 16)) >>> 0
      : u32be(bytes, offset);

  const ifd = tiff + read32(tiff + 4);
  if (ifd + 2 > end) {
    return 1;
  }

  const entryCount = read16(ifd);
  for (let index = 0; index < entryCount; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > end) {
      return 1;
    }
    if (read16(entry) === 0x0112) {
      return read16(entry + 8);
    }
  }
  return 1;
};

const parseJpeg = (bytes: Uint8Array): ImageDimensions | null => {
  let orientation = 1;
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (at(bytes, offset) !== 0xff) {
      return null;
    }

    const marker = at(bytes, offset + 1);
    // 채움 바이트(0xFF 연속)와 길이 없는 마커(RSTn, TEM)는 건너뛴다.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    // 프레임 헤더 전에 스캔 시작·이미지 끝이 오면 크기를 알 수 없다.
    if (marker === 0xda || marker === 0xd9) {
      return null;
    }

    const segmentLength = u16be(bytes, offset + 2);
    const segmentEnd = offset + 2 + segmentLength;

    if (marker === 0xe1) {
      if (segmentEnd > bytes.length) {
        return null;
      }
      orientation = readExifOrientation(bytes, offset + 4, segmentEnd) ?? orientation;
    }

    // SOFn (C0~CF, 단 DHT C4 · JPG C8 · DAC CC 제외): 정밀도(1) 뒤에 높이(2) · 너비(2).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (offset + 9 > bytes.length) {
        return null;
      }
      const height = u16be(bytes, offset + 5);
      const width = u16be(bytes, offset + 7);
      // EXIF 방향 5~8 은 90°/270° 회전이라 보이는 가로·세로가 바뀐다.
      return orientation >= 5 && orientation <= 8
        ? toDimensions(height, width)
        : toDimensions(width, height);
    }

    offset = segmentEnd;
  }

  return null;
};

const indexOfAscii = (
  bytes: Uint8Array,
  text: string,
  from: number,
  until: number,
): number => {
  const codes = Array.from(text, (char) => char.charCodeAt(0));
  for (let index = from; index + codes.length <= until; index += 1) {
    if (codes.every((code, offset) => at(bytes, index + offset) === code)) {
      return index;
    }
  }
  return -1;
};

/**
 * AVIF/HEIC(ISOBMFF): `meta` 상자의 `ispe`(이미지 공간 크기)를 읽는다.
 *
 * 썸네일·알파·그리드 타일도 각자 `ispe`를 가지므로 가장 넓은 것을 본 이미지로 본다.
 * 속성 상자(`ipco`)가 끝까지 들어왔는지는 그 뒤에 오는 `ipma` 로 확인한다 — 중간에 잘린
 * 상태로 읽으면 뒤쪽의 `irot`(회전)을 놓칠 수 있다.
 */
const parseIsoBmff = (bytes: Uint8Array): ImageDimensions | null => {
  const ipma = indexOfAscii(bytes, "ipma", 8, bytes.length);
  if (ipma < 0) {
    return null;
  }

  let best: ImageDimensions | null = null;
  for (
    let found = indexOfAscii(bytes, "ispe", 8, ipma);
    found >= 0;
    found = indexOfAscii(bytes, "ispe", found + 4, ipma)
  ) {
    // "ispe"(4) + 버전·플래그(4) + 너비(4) + 높이(4)
    const candidate = toDimensions(u32be(bytes, found + 8), u32be(bytes, found + 12));
    if (
      candidate &&
      (!best || candidate.width * candidate.height > best.width * best.height)
    ) {
      best = candidate;
    }
  }
  if (!best) {
    return null;
  }

  const irot = indexOfAscii(bytes, "irot", 8, ipma);
  // irot 의 하위 2비트 × 90° 반시계 회전. 1·3 이면 가로·세로가 바뀐다.
  return irot >= 0 && (at(bytes, irot + 4) & 0x03) % 2 === 1
    ? toDimensions(best.height, best.width)
    : best;
};

const ISO_BMFF_BRANDS = new Set(["avif", "avis", "heic", "heix", "mif1", "msf1"]);

/**
 * 이미지 앞부분 바이트에서 보이는 방향의 픽셀 크기를 읽는다.
 * 모르는 포맷이거나 바이트가 아직 모자라면 `null`.
 */
export const parseImageDimensions = (bytes: Uint8Array): ImageDimensions | null => {
  if (bytes.length < 12) {
    return null;
  }
  if (at(bytes, 0) === 0xff && at(bytes, 1) === 0xd8) {
    return parseJpeg(bytes);
  }
  if (PNG_SIGNATURE.every((value, index) => at(bytes, index) === value)) {
    return parsePng(bytes);
  }
  const head = ascii(bytes, 0, 6);
  if (head === "GIF87a" || head === "GIF89a") {
    return parseGif(bytes);
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return parseWebp(bytes);
  }
  if (ascii(bytes, 4, 4) === "ftyp" && ISO_BMFF_BRANDS.has(ascii(bytes, 8, 4))) {
    return parseIsoBmff(bytes);
  }
  return null;
};

/**
 * 이 비율(가로/세로)을 넘어야 가로로 본다. 포스터는 2:3 아니면 3:2 이고, 가로 행은 3:2 틀에
 * `object-cover`로 채우므로 정사각에 가까운 이미지를 가로로 두면 위아래가 크게 잘린다.
 */
const LANDSCAPE_MIN_ASPECT_RATIO = 1.2;

/**
 * 사진·글 행의 배치를 고른다. 가로/세로가 1.2 보다 크면 `landscape`, 그 밖은 `portrait`.
 * 크기를 모르면(읽기 실패) 세로 포스터가 기본이라 `portrait`.
 */
export const resolveImageOrientation = (
  dimensions: ImageDimensions | null,
): "landscape" | "portrait" =>
  dimensions && dimensions.width / dimensions.height > LANDSCAPE_MIN_ASPECT_RATIO
    ? "landscape"
    : "portrait";
