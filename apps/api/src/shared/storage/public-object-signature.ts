import { timingSafeEqual } from "node:crypto";
import type { AppBindings } from "../env/bindings";

const PUBLIC_MEDIA_ROUTE_PREFIX = "/api/public/media";
export const PUBLIC_URL_SIGNING_SECRET_ENV_KEY = "R2_PUBLIC_URL_SIGNING_SECRET";
const PREVIOUS_PUBLIC_URL_SIGNING_SECRET_ENV_KEY =
  "R2_PUBLIC_URL_SIGNING_SECRET_PREVIOUS";
const LEGACY_PUBLIC_URL_SIGNING_SECRET_ENV_KEY = "BETTER_AUTH_SECRET";
const PUBLIC_URL_SIGNING_SECRET_MIN_LENGTH = 32;

const textEncoder = new TextEncoder();

const readRuntimeValue = (
  env: AppBindings,
  key: keyof AppBindings,
): string | undefined => {
  const bindingValue = env[key];
  if (typeof bindingValue === "string" && bindingValue.trim()) {
    return bindingValue.trim();
  }

  const processValue = process.env[String(key)];
  if (processValue?.trim()) {
    return processValue.trim();
  }

  return undefined;
};

export const resolvePublicObjectSigningSecret = (
  env: AppBindings,
): string | undefined => {
  const secret = readRuntimeValue(
    env,
    PUBLIC_URL_SIGNING_SECRET_ENV_KEY as keyof AppBindings,
  );
  return secret && secret.length >= PUBLIC_URL_SIGNING_SECRET_MIN_LENGTH
    ? secret
    : undefined;
};

export const resolvePublicObjectSigningSecrets = (
  env: AppBindings,
): string[] => {
  const candidates = [
    readRuntimeValue(
      env,
      PUBLIC_URL_SIGNING_SECRET_ENV_KEY as keyof AppBindings,
    ),
    readRuntimeValue(
      env,
      PREVIOUS_PUBLIC_URL_SIGNING_SECRET_ENV_KEY as keyof AppBindings,
    ),
    readRuntimeValue(
      env,
      LEGACY_PUBLIC_URL_SIGNING_SECRET_ENV_KEY as keyof AppBindings,
    ),
  ].filter(
    (value): value is string =>
      typeof value === "string" &&
      value.length >= PUBLIC_URL_SIGNING_SECRET_MIN_LENGTH,
  );

  return [...new Set(candidates)];
};

export const resolvePublicObjectBaseOrigin = (
  env: AppBindings,
): string | undefined => {
  const configuredUrl = readRuntimeValue(env, "BETTER_AUTH_URL");
  if (!configuredUrl) {
    return undefined;
  }

  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
};

const encodeKeyForPublicUrl = (key: string) => {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
};

const signObjectKey = async (
  objectKey: string,
  secret: string,
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(objectKey),
  );
  return Buffer.from(signatureBuffer).toString("base64url");
};

const timingSafeEqualString = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
};

export const buildSignedPublicObjectUrl = async (input: {
  baseUrl: string;
  objectKey: string;
  signingSecret: string;
}): Promise<string> => {
  const signature = await signObjectKey(input.objectKey, input.signingSecret);
  const encodedKey = encodeKeyForPublicUrl(input.objectKey);
  const url = new URL(
    `${PUBLIC_MEDIA_ROUTE_PREFIX}/${encodedKey}`,
    input.baseUrl,
  );
  url.searchParams.set("sig", signature);
  return url.toString();
};

export const verifySignedPublicObjectSignature = async (input: {
  objectKey: string;
  signature: string | null | undefined;
  signingSecret?: string;
  signingSecrets?: readonly string[];
}): Promise<boolean> => {
  const signature = input.signature?.trim();
  if (!signature) {
    return false;
  }

  const signingSecrets = input.signingSecrets ?? [];
  const candidateSecrets =
    input.signingSecret === undefined
      ? [...signingSecrets]
      : [input.signingSecret, ...signingSecrets];
  const uniqueSecrets = [
    ...new Set(candidateSecrets.filter((value) => value.length > 0)),
  ];

  for (const secret of uniqueSecrets) {
    const expected = await signObjectKey(input.objectKey, secret);
    if (timingSafeEqualString(expected, signature)) {
      return true;
    }
  }

  return false;
};
