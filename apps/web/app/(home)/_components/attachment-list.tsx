import { ExternalLink, FileText } from "lucide-react";
import type { ApiAttachment } from "@yonyoung/contracts";

type AttachmentListProps = {
  attachments: ApiAttachment[];
  "data-testid"?: string;
};

/** 파일 크기를 사람이 읽기 좋은 단위로 변환합니다. */
const formatFileSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

/* 상자 대신 가는 선으로 나눈 행. 목록 맨 위 선은 ul 의 border-t 가 긋는다. */
const rowClassName =
  "group flex min-h-16 items-center gap-4 border-b border-(--surface-border) py-4 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)";
const titleClassName =
  "block truncate text-base font-medium text-(--text-primary) underline-offset-4 group-hover:underline";
const detailClassName = "mt-0.5 block truncate text-sm text-(--text-muted)";
const actionClassName =
  "shrink-0 text-sm font-medium uppercase tracking-[0.04em] text-(--text-primary)";

/**
 * 공개 첨부파일 목록 — 서버 컴포넌트.
 *
 * 두 종류의 항목을 렌더링합니다:
 * - 파일 항목: same-origin 미디어 URL이므로 <a download>로 한글 원본 파일명을 지정해 다운로드.
 *   (API의 Content-Disposition은 직접 접근 시의 ASCII 폴백)
 * - 링크 항목(구글 독스 등): 새 탭으로 외부 링크를 엽니다.
 */
export function AttachmentList({
  attachments,
  "data-testid": dataTestId,
}: AttachmentListProps) {
  if (attachments.length === 0) {
    return null;
  }

  return (
    <ul
      className="m-0 list-none border-t border-(--surface-border) p-0"
      data-testid={dataTestId}
    >
      {attachments.map((attachment) => (
        <li key={attachment.id}>
          {attachment.linkUrl ? (
            <a
              href={attachment.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={rowClassName}
            >
              <ExternalLink
                className="h-5 w-5 shrink-0 text-(--text-muted)"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className={titleClassName}>{attachment.title}</span>
                <span className={detailClassName}>{attachment.linkUrl}</span>
              </span>
              <span className={actionClassName}>링크 열기</span>
            </a>
          ) : (
            <a
              href={attachment.fileUrl ?? "#"}
              download={attachment.fileName ?? undefined}
              className={rowClassName}
            >
              <FileText className="h-5 w-5 shrink-0 text-(--text-muted)" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className={titleClassName}>{attachment.title}</span>
                <span className={detailClassName}>
                  {attachment.fileName ?? "파일"} ·{" "}
                  {formatFileSize(attachment.fileSize ?? 0)}
                </span>
              </span>
              <span className={actionClassName}>다운로드</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
