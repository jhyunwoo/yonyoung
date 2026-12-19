import type { ApiAuditActor } from "@yonyoung/contracts";
import { formatKoreanDate } from "@/shared/utils/date-formatters";
import { formatAuditActor } from "@/features/dashboard/model/audit-display";

type LastUpdatedMetaProps = {
  updatedAt: number;
  updatedBy: ApiAuditActor | null;
  className?: string;
};

export default function LastUpdatedMeta({
  updatedAt,
  updatedBy,
  className,
}: LastUpdatedMetaProps) {
  return (
    <p className={className ?? "text-xs text-ink-muted"}>
      최근 수정: {formatKoreanDate(updatedAt)} · {formatAuditActor(updatedBy)}
    </p>
  );
}
