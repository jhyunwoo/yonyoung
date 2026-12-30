import type { PostDraft } from "@/features/dashboard/model/post-draft";

/**
 * 활동·전시 글의 임시 저장소(IndexedDB). 글과 사진을 다른 object store에 두어, 글을 칠 때마다
 * 사진까지 다시 쓰지 않는다.
 */
const DATABASE_NAME = "yonyoung-post-drafts";
const DRAFTS = "drafts";
/** 키는 `[임시 저장 키, 사진 id]`. */
const PHOTOS = "photos";

// 로그아웃하면서 떠나는 폼이 남은 내용을 다시 저장하지 못하게 한다. 로그인은 외부 페이지를 다녀와
// 문서를 새로 불러오므로 되돌릴 필요가 없다.
let isSignedOut = false;

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DRAFTS);
      request.result.createObjectStore(PHOTOS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let connection: Promise<IDBDatabase> | null = null;

/** 연결은 열어 둔다. 새로고침하는 문서는 새로 여는 것을 기다려 주지 않아 마지막 입력이 사라진다. */
const openTransaction = async (
  stores: string[],
  mode: IDBTransactionMode,
): Promise<IDBTransaction> => {
  connection ??= openDatabase();
  try {
    return (await connection).transaction(stores, mode);
  } catch {
    // 브라우저가 연결을 끊을 수 있다(iOS는 앱을 오래 떠나 있으면 끊는다). 한 번 다시 연다.
    connection = openDatabase();
    return (await connection).transaction(stores, mode);
  }
};

/** `run`이 돌려준 요청들은 트랜잭션이 끝난 뒤에 읽는다. 용량이 차면 통째로 취소된다. */
const runTransaction = async <T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction) => T,
): Promise<T> => {
  const transaction = await openTransaction(stores, mode);
  return new Promise<T>((resolve, reject) => {
    transaction.onabort = () => reject(transaction.error);
    const result = run(transaction);
    transaction.oncomplete = () => resolve(result);
  });
};

const photoRange = (key: string): IDBKeyRange => IDBKeyRange.bound([key], [key, []]);

const readPhotoIds = (keys: IDBValidKey[]): string[] =>
  (keys as [string, string][]).map(([, photoId]) => photoId);

/** 글의 모양은 부르는 쪽이 `parsePostDraft`로 확인한다. */
export const loadPostDraft = async (
  key: string,
): Promise<{ draft: unknown; photos: Map<string, File> }> => {
  const { draft, photoKeys, files } = await runTransaction(
    [DRAFTS, PHOTOS],
    "readonly",
    (transaction) => {
      const photos = transaction.objectStore(PHOTOS);
      return {
        draft: transaction.objectStore(DRAFTS).get(key) as IDBRequest<unknown>,
        photoKeys: photos.getAllKeys(photoRange(key)),
        files: photos.getAll(photoRange(key)) as IDBRequest<unknown[]>,
      };
    },
  );

  return {
    draft: draft.result,
    photos: new Map(
      readPhotoIds(photoKeys.result).flatMap((photoId, index) => {
        const file = files.result[index];
        return file instanceof File ? [[photoId, file] as const] : [];
      }),
    ),
  };
};

/**
 * 사진은 목록에서 빠진 것만 지우고 새로 고른 것만 쓴다. 글은 사진과 따로 바로 커밋해, 문서를
 * 떠나는 중이거나 사진을 담을 용량이 없어도 글은 남게 한다.
 */
export const savePostDraft = async (
  key: string,
  draft: PostDraft,
  files: ReadonlyMap<string, File>,
): Promise<void> => {
  if (isSignedOut) {
    return;
  }

  const savedText = runTransaction([DRAFTS], "readwrite", (transaction) => {
    transaction.objectStore(DRAFTS).put(draft, key);
    transaction.commit();
  });
  const savedPhotos = runTransaction([PHOTOS], "readwrite", (transaction) => {
    const photos = transaction.objectStore(PHOTOS);
    const photoKeys = photos.getAllKeys(photoRange(key));
    photoKeys.onsuccess = () => {
      const savedIds = new Set(readPhotoIds(photoKeys.result));
      for (const photoId of savedIds) {
        if (!files.has(photoId)) {
          photos.delete([key, photoId]);
        }
      }
      for (const [photoId, file] of files) {
        if (!savedIds.has(photoId)) {
          photos.put(file, [key, photoId]);
        }
      }
    };
  });
  await Promise.all([savedText, savedPhotos]);
};

export const deletePostDraft = async (key: string): Promise<void> => {
  await runTransaction([DRAFTS, PHOTOS], "readwrite", (transaction) => {
    transaction.objectStore(DRAFTS).delete(key);
    transaction.objectStore(PHOTOS).delete(photoRange(key));
  });
};

/** 로그아웃할 때 부른다. 지우지 못해도 로그아웃은 끝까지 가야 하므로 던지지 않는다. */
export const clearPostDrafts = async (): Promise<void> => {
  isSignedOut = true;
  try {
    await runTransaction([DRAFTS, PHOTOS], "readwrite", (transaction) => {
      transaction.objectStore(DRAFTS).clear();
      transaction.objectStore(PHOTOS).clear();
    });
  } catch {
    // 남더라도 키에 사용자 id가 있어 다른 계정에는 보이지 않는다.
  }
};
