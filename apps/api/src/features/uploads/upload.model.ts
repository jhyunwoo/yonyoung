export type PresignService = {
  issuePresignedPutUrl: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
    /** 객체 키의 무작위 부분. 생략하면 새로 만든다. */
    fileId?: string;
  }) => Promise<{
    uploadUrl: string;
    objectKey: string;
    publicUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  initiateMultipartUpload: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
  }) => Promise<{
    uploadId: string;
    objectKey: string;
    publicUrl: string;
    partSize: number;
    maxPartNumber: number;
  }>;
  issueMultipartUploadPartUrl: (input: {
    uploadId: string;
    objectKey: string;
    partNumber: number;
    contentLength: number;
  }) => Promise<{
    uploadUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  completeMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }) => Promise<{
    objectKey: string;
    publicUrl: string;
  }>;
  abortMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
  }) => Promise<void>;
};

/** `scheduleRemovedUploadCleanup(c, deps, before, after)`를 주입하기 위한 포트. 아직 쓰는 곳은 없다. */
export type ScheduleUploadCleanup = (
  before: readonly unknown[],
  after?: readonly unknown[],
) => Promise<void>;
