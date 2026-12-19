import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  NoSuchUpload,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { AppBindings } from "../../shared/env/bindings";
import type { PresignService } from "../../lib/services/types";

import { MissingStorageConfigError } from "../../shared/errors/storage-config-error";
import {
  PRESIGNED_URL_EXPIRES_IN_SECONDS,
  UPLOAD_LIMITS,
  type ManagedUploadResourcePath,
  type ManagedUploadSlot,
} from "../../shared/storage/object-keys";
import {
  PUBLIC_URL_SIGNING_SECRET_ENV_KEY,
  buildSignedPublicObjectUrl,
  resolvePublicObjectBaseOrigin,
  resolvePublicObjectSigningSecret,
} from "../../shared/storage/public-object-signature";

type StorageEnv = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicReadBaseUrl: string;
  publicUrlSigningSecret: string;
};

const storageEnvKeyMap = {
  endpoint: "R2_S3_ENDPOINT",
  accessKeyId: "R2_ACCESS_KEY_ID",
  secretAccessKey: "R2_SECRET_ACCESS_KEY",
  bucket: "R2_BUCKET",
} as const;

type StorageEnvKey = keyof typeof storageEnvKeyMap;

const getEnvValue = (
  env: AppBindings,
  key: StorageEnvKey,
): string | undefined => {
  const envKey = storageEnvKeyMap[key];
  const bindingValue = env[envKey];
  if (typeof bindingValue === "string" && bindingValue.trim()) {
    return bindingValue.trim();
  }

  const processValue = process.env[envKey];
  if (processValue?.trim()) {
    return processValue.trim();
  }

  return undefined;
};

const sanitizeFileName = (fileName: string): string => {
  const trimmed = fileName.trim();
  if (!trimmed) {
    return "file";
  }

  return trimmed.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
};

const createFileToken = (fileName: string, fileId?: string): string => {
  const safeFileName = sanitizeFileName(fileName);
  return `${fileId ?? crypto.randomUUID()}-${safeFileName}`;
};

const resolveStorageEnv = (env: AppBindings): StorageEnv => {
  const endpoint = getEnvValue(env, "endpoint");
  const accessKeyId = getEnvValue(env, "accessKeyId");
  const secretAccessKey = getEnvValue(env, "secretAccessKey");
  const bucket = getEnvValue(env, "bucket");
  const publicReadBaseUrl = resolvePublicObjectBaseOrigin(env);
  const publicUrlSigningSecret = resolvePublicObjectSigningSecret(env);

  const missingKeys: string[] = [];
  if (!endpoint) {
    missingKeys.push(storageEnvKeyMap.endpoint);
  }
  if (!accessKeyId) {
    missingKeys.push(storageEnvKeyMap.accessKeyId);
  }
  if (!secretAccessKey) {
    missingKeys.push(storageEnvKeyMap.secretAccessKey);
  }
  if (!bucket) {
    missingKeys.push(storageEnvKeyMap.bucket);
  }
  if (!publicReadBaseUrl) {
    missingKeys.push("BETTER_AUTH_URL");
  }
  if (!publicUrlSigningSecret) {
    missingKeys.push(PUBLIC_URL_SIGNING_SECRET_ENV_KEY);
  }

  if (missingKeys.length > 0) {
    throw new MissingStorageConfigError(missingKeys);
  }

  const resolvedEndpoint = endpoint as string;
  const resolvedAccessKeyId = accessKeyId as string;
  const resolvedSecretAccessKey = secretAccessKey as string;
  const resolvedBucket = bucket as string;

  return {
    endpoint: resolvedEndpoint,
    accessKeyId: resolvedAccessKeyId,
    secretAccessKey: resolvedSecretAccessKey,
    bucket: resolvedBucket,
    publicReadBaseUrl: publicReadBaseUrl as string,
    publicUrlSigningSecret: publicUrlSigningSecret as string,
  };
};

const buildObjectKey = (input: {
  actorId: string;
  resource: ManagedUploadResourcePath;
  slot: ManagedUploadSlot;
  fileName: string;
  fileId?: string;
}): string => {
  return `${input.resource}/${input.actorId}/${input.slot}/${createFileToken(input.fileName, input.fileId)}`;
};

/**
 * AWS SDK v3 exposes NoSuchUpload as a modeled client exception. R2's
 * S3-compatible endpoint may preserve only the service error name, so accept
 * that exact modeled name as a fallback without swallowing other 4xx/5xx or
 * transport failures.
 */
export const isNoSuchMultipartUploadError = (error: unknown): boolean => {
  if (error instanceof NoSuchUpload) {
    return true;
  }

  if (typeof error !== "object" || error === null) {
    return false;
  }

  const serviceError = error as {
    name?: unknown;
    $fault?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return (
    serviceError.name === "NoSuchUpload" &&
    serviceError.$fault === "client" &&
    serviceError.$metadata?.httpStatusCode === 404
  );
};

export const createR2PresignService = (env: AppBindings): PresignService => {
  const storageEnv = resolveStorageEnv(env);
  const client = new S3Client({
    region: "auto",
    endpoint: storageEnv.endpoint,
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: storageEnv.accessKeyId,
      secretAccessKey: storageEnv.secretAccessKey,
    },
  });

  const resolvePublicUrlFromObjectKey = async (objectKey: string) => {
    return buildSignedPublicObjectUrl({
      baseUrl: storageEnv.publicReadBaseUrl,
      objectKey,
      signingSecret: storageEnv.publicUrlSigningSecret,
    });
  };

  return {
    async issuePresignedPutUrl(input) {
      const objectKey = buildObjectKey(input);

      const command = new PutObjectCommand({
        Bucket: storageEnv.bucket,
        Key: objectKey,
        ContentType: input.contentType,
        ContentLength: input.fileSize,
      });

      const uploadUrl = await getSignedUrl(client, command, {
        expiresIn: PRESIGNED_URL_EXPIRES_IN_SECONDS,
        // presigner는 content-type을 기본으로 서명에서 뺀다. 묶지 않으면 허용 목록을 통과한
        // 선언과 다른 형식(text/html 등)으로 올려 스토리지 도메인에서 그대로 서빙할 수 있다.
        signableHeaders: new Set(["content-type"]),
      });

      return {
        uploadUrl,
        objectKey,
        publicUrl: await resolvePublicUrlFromObjectKey(objectKey),
        requiredHeaders: {
          "Content-Type": input.contentType,
        },
      };
    },

    async initiateMultipartUpload(input) {
      const objectKey = buildObjectKey(input);

      const created = await client.send(
        new CreateMultipartUploadCommand({
          Bucket: storageEnv.bucket,
          Key: objectKey,
          ContentType: input.contentType,
        }),
      );

      if (!created.UploadId) {
        throw new Error("multipart uploadId 생성에 실패했습니다.");
      }

      const maxPartNumber = Math.ceil(
        input.fileSize / UPLOAD_LIMITS.multipartPartSizeBytes,
      );

      return {
        uploadId: created.UploadId,
        objectKey,
        publicUrl: await resolvePublicUrlFromObjectKey(objectKey),
        partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        maxPartNumber,
      };
    },

    async issueMultipartUploadPartUrl(input) {
      const command = new UploadPartCommand({
        Bucket: storageEnv.bucket,
        Key: input.objectKey,
        UploadId: input.uploadId,
        PartNumber: input.partNumber,
        ContentLength: input.contentLength,
      });

      const uploadUrl = await getSignedUrl(client, command, {
        expiresIn: PRESIGNED_URL_EXPIRES_IN_SECONDS,
      });

      return {
        uploadUrl,
        requiredHeaders: {
          "Content-Length": String(input.contentLength),
        },
      };
    },

    async completeMultipartUpload(input) {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: storageEnv.bucket,
          Key: input.objectKey,
          UploadId: input.uploadId,
          MultipartUpload: {
            Parts: [...input.parts]
              .sort((a, b) => a.partNumber - b.partNumber)
              .map((part) => ({
                ETag: part.etag,
                PartNumber: part.partNumber,
              })),
          },
        }),
      );

      return {
        objectKey: input.objectKey,
        publicUrl: await resolvePublicUrlFromObjectKey(input.objectKey),
      };
    },

    async abortMultipartUpload(input) {
      await client.send(
        new AbortMultipartUploadCommand({
          Bucket: storageEnv.bucket,
          Key: input.objectKey,
          UploadId: input.uploadId,
        }),
      );
    },
  };
};
