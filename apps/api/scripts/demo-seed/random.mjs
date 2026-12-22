import { createHash } from "node:crypto";

const digest = (name) => createHash("sha256").update(name).digest();

const formatUuid = (bytes) => {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  // UUID v4 자리 표시(version, variant)
  hex[6] = `4${hex[6][1]}`;
  hex[8] = `${"89ab"[bytes[8] & 3]}${hex[8][1]}`;
  const text = hex.slice(0, 16).join("");
  return [
    text.slice(0, 8),
    text.slice(8, 12),
    text.slice(12, 16),
    text.slice(16, 20),
    text.slice(20),
  ].join("-");
};

/** 같은 이름이면 언제나 같은 UUID. 다른 항목을 더하거나 빼도 바뀌지 않는다. */
export const uuidFrom = (name) => formatUuid(digest(name));

/** Better Auth 가 만드는 회원 id 와 같은 모양(영문·숫자 32자). */
export const userIdFrom = (name) =>
  digest(`user:${name}`).toString("hex").slice(0, 32);

/** 이름마다 독립된 고정 시드 난수(mulberry32). */
export const createRandom = (name) => {
  let state = digest(name).readUInt32LE(0);
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    /** min 이상 max 이하의 정수 */
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (probability) => next() < probability,
    /** [값, 가중치] 목록에서 하나 */
    weighted: (entries) => {
      const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
      let point = next() * total;
      for (const [value, weight] of entries) {
        point -= weight;
        if (point < 0) {
          return value;
        }
      }
      return entries.at(-1)[0];
    },
    shuffle: (items) => {
      const result = [...items];
      for (let index = result.length - 1; index > 0; index -= 1) {
        const other = Math.floor(next() * (index + 1));
        [result[index], result[other]] = [result[other], result[index]];
      }
      return result;
    },
    uuid: () =>
      formatUuid(Array.from({ length: 16 }, () => Math.floor(next() * 256))),
  };
};
