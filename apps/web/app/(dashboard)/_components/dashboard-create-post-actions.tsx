"use client";

import Link from "next/link";
import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/app/(dashboard)/_components/ui/button";
import { ButtonLink } from "@/app/(dashboard)/_components/ui/button-link";
import type { ButtonVariant } from "@/app/(dashboard)/_components/ui/button-styles";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";

type GenerationOption = Pick<DashboardGenerationOption, "id" | "name" | "path">;

type CreatePostActionProps = {
  label: string;
  /** 기수 경로 뒤에 붙는 작성 화면 주소. */
  segment: string;
  variant: ButtonVariant;
  testId: string;
  generations: readonly GenerationOption[];
};

const CreatePostAction = ({
  label,
  segment,
  variant,
  testId,
  generations,
}: CreatePostActionProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleMouseDown = (event: MouseEvent): void => {
      if (
        event.target instanceof Node &&
        containerRef.current?.contains(event.target) === true
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsOpen(false);
        containerRef.current?.querySelector("button")?.focus();
      }
    };

    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const [onlyGeneration] = generations;
  if (generations.length === 1 && onlyGeneration) {
    return (
      <ButtonLink
        href={`${onlyGeneration.path}/${segment}`}
        // 보이는 링크를 미리 받으면 대상 화면의 API까지 부른다(sidebar-footer.tsx 참고).
        prefetch={false}
        variant={variant}
        leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
      >
        {label}
      </ButtonLink>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(event) => {
        if (
          event.relatedTarget !== null &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setIsOpen(false);
        }
      }}
    >
      <Button
        data-testid={testId}
        variant={variant}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((previous) => !previous)}
        leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
        trailingIcon={<ChevronDown className="h-4 w-4" aria-hidden="true" />}
      >
        {label}
      </Button>
      {isOpen && (
        <ul
          aria-label={`${label}: 기수 선택`}
          className="absolute top-full left-0 z-20 mt-2 max-h-72 w-full min-w-40 overflow-y-auto rounded-md border border-hairline bg-surface-raised py-1 shadow-elevated"
        >
          {generations.map((generation) => (
            <li key={generation.id}>
              <Link
                href={`${generation.path}/${segment}`}
                prefetch={false}
                // 떠난 화면은 상태째 보관되므로, 닫지 않으면 뒤로 왔을 때 열려 있다.
                onClick={() => setIsOpen(false)}
                className="flex min-h-11 items-center px-3 py-2 text-body-sm font-medium text-ink-secondary transition-colors duration-150 hover:bg-canvas-soft hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring) motion-reduce:transition-none"
              >
                {generation.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** 대시보드 홈의 올리기 버튼. 부장 이상에게만 그린다. */
export default function DashboardCreatePostActions({
  generations,
  canManageGenerations,
}: {
  /** 오래된 기수부터 정렬돼 있다. 읽지 못했으면 null. */
  generations: readonly GenerationOption[] | null;
  canManageGenerations: boolean;
}) {
  if (generations === null) {
    return (
      <p role="status" className="max-w-sm text-body-sm text-danger-text">
        기수 목록을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.
      </p>
    );
  }

  if (generations.length === 0) {
    return (
      <p className="max-w-sm text-body-sm text-ink-secondary">
        글을 올릴 수 있는 기수가 없습니다.{" "}
        {canManageGenerations ? (
          <>
            <Link
              href="/dashboard/settings/generations"
              prefetch={false}
              className="rounded-sm font-medium text-primary-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring)"
            >
              전체 기수 관리
            </Link>
            에서 기수를 확인해 주세요.
          </>
        ) : (
          "기수가 보이지 않으면 회장단에게 배정을 요청해 주세요."
        )}
      </p>
    );
  }

  const newestFirst = [...generations].reverse();

  return (
    <>
      <CreatePostAction
        label="활동 올리기"
        segment="activities/new"
        variant="primary"
        testId="dashboard-create-activity-toggle"
        generations={newestFirst}
      />
      <CreatePostAction
        label="전시 올리기"
        segment="exhibitions/new"
        variant="secondary"
        testId="dashboard-create-exhibition-toggle"
        generations={newestFirst}
      />
    </>
  );
}
