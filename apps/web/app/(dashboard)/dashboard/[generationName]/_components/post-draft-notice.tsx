import { Alert } from "@/app/(dashboard)/_components/ui/alert";
import { Button } from "@/app/(dashboard)/_components/ui/button";
import type { PostDraftState } from "@/features/dashboard/client/use-post-draft";
import {
  formatKoreanMonthDayTime,
  formatKoreanTime,
} from "@/shared/utils/date-formatters";

/** 이전에 쓰던 내용이 있으면 폼 위에서 이어서 쓸지 묻는다. */
export function PostDraftNotice({ draft }: { draft: PostDraftState }) {
  if (!draft.pending) {
    return null;
  }

  const { savedAt, isOutdated } = draft.pending;
  return (
    <Alert tone={isOutdated ? "warning" : "info"} className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p>
          작성하던 내용이 있습니다 ({formatKoreanMonthDayTime(savedAt)}).
          {isOutdated ? " 그 뒤에 이 글이 다시 수정됐습니다." : null}
        </p>
        <div className="flex gap-2">
          <Button data-testid="post-draft-restore" size="sm" onClick={draft.restore}>
            이어서 쓰기
          </Button>
          <Button
            data-testid="post-draft-discard"
            size="sm"
            variant="ghost"
            onClick={draft.discard}
          >
            버리기
          </Button>
        </div>
      </div>
    </Alert>
  );
}

/** 제출 버튼 옆의 임시 저장 상태. */
export function PostDraftStatus({ draft }: { draft: PostDraftState }) {
  if (draft.isFailed) {
    return (
      <p role="status" className="self-center text-xs text-warning-text">
        임시 저장하지 못했습니다. 글은 그대로 올릴 수 있습니다.
      </p>
    );
  }

  return draft.savedAt === null ? null : (
    <p className="self-center text-xs text-ink-muted">
      {formatKoreanTime(draft.savedAt)}에 임시 저장됨
    </p>
  );
}
