import { logger } from "../../shared/logging/logger";
import { parseManagedObjectKey } from "../../shared/storage/object-keys";
import { findUnreferencedObjectKeys } from "./orphan-sweep";

/**
 * 항목을 지우거나 사진을 교체·제거한 직후, 더는 쓰이지 않는 R2 객체를 바로 지운다.
 *
 * DB 삭제는 soft delete라 행이 남고, 예전에는 파일도 R2에 그대로 남아 주소를 아는 사람은
 * 계속 받을 수 있었다. 같은 파일을 다른 행이나 본문이 아직 쓰고 있을 수 있으므로, 지우기 전에
 * 살아 있는 행 전체에서 참조를 다시 확인한다(soft delete된 행은 참조로 보지 않는다).
 */

export const deleteUnreferencedObjects = async (input: {
  database: Pick<D1Database, "prepare">;
  bucket: Pick<R2Bucket, "head" | "delete">;
  keys: readonly string[];
  /** 지울 객체의 용량을 업로드 URL이 만료될 때까지 잡아 두고, 지워도 되는 키를 돌려준다. */
  holdCapacity: (
    objects: { key: string; size: number; uploadedAt: number }[],
  ) => Promise<string[]>;
}): Promise<string[]> => {
  const candidates = input.keys.filter(
    (key) => parseManagedObjectKey(key) !== null,
  );
  if (candidates.length === 0) {
    return [];
  }

  // 참조 조회가 실패하면 예외가 전파되어 삭제에 도달하지 않는다.
  const unreferenced = await findUnreferencedObjectKeys(
    input.database,
    candidates,
  );
  const objects = await Promise.all(
    unreferenced.map(async (key) => {
      try {
        const object = await input.bucket.head(key);
        return object
          ? [{ key, size: object.size, uploadedAt: object.uploaded.getTime() }]
          : [];
      } catch (error) {
        logger.warn({
          event: "r2.removed_upload_cleanup.head_failed",
          error: error instanceof Error ? error.message : String(error),
        });
        // 한 객체의 일시적 오류로 나머지 정리를 멈추지 않는다. 크기를 모르므로 방금 올린,
        // 한도에 들어가지 않는 객체로 본다: 본인 삭제면 남기고, 다른 사람의 삭제면 지운다.
        return [
          { key, size: Number.POSITIVE_INFINITY, uploadedAt: Date.now() },
        ];
      }
    }),
  );
  const deletable = await input.holdCapacity(objects.flat());
  if (deletable.length > 0) {
    await input.bucket.delete(deletable);
  }
  logger.info({
    event: "r2.removed_upload_cleanup.completed",
    candidateCount: candidates.length,
    deletedCount: deletable.length,
  });
  return deletable;
};
