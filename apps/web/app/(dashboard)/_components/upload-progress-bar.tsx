import { clampProgress } from "@/features/media/model/weighted-upload-progress";

type UploadProgressBarProps = {
  progressPercent: number | null;
  label?: string;
  className?: string;
};

export default function UploadProgressBar({
  progressPercent,
  label = "이미지 업로드 진행률",
  className,
}: UploadProgressBarProps) {
  if (progressPercent === null) {
    return null;
  }

  const normalizedProgress = clampProgress(progressPercent);
  const wrapperClassName = className ?? "mt-2";

  return (
    <div className={wrapperClassName}>
      <p className="text-xs text-ink-muted">
        {label}: {normalizedProgress}%
      </p>
      <div
        className="mt-1 h-2 w-full overflow-hidden rounded-full bg-hairline"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={normalizedProgress}
        aria-label={label}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
          style={{ width: `${normalizedProgress}%` }}
        />
      </div>
    </div>
  );
}
