export type UploadedUsage = {
  bytes: number;
  objectCount: number;
  /** 목록 한 번(최대 1,000개)에 다 읽었는지. 아니면 두 값은 일부만 센 것이다. */
  complete: boolean;
};

/** 키가 keyPrefix로 시작하는 업로드 객체의 크기 합과 개수. */
export const readUploadedUsage = async (
  bucket: R2Bucket,
  keyPrefix: string,
): Promise<UploadedUsage> => {
  const { objects, truncated } = await bucket.list({ prefix: keyPrefix });
  return {
    bytes: objects.reduce((total, object) => total + object.size, 0),
    objectCount: objects.length,
    complete: !truncated,
  };
};
