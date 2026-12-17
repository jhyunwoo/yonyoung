"use client";

import { useSyncExternalStore } from "react";
import { isGraduationSnapApplyClosed } from "@/features/public/model/graduation-snap";
import {
  CLOSED_BUTTON_CLASS,
  PRIMARY_BUTTON_CLASS,
} from "@/app/(home)/about/graduation-snap/_components/button-classes";

type ApplyButtonProps = {
  applyUrl: string;
  label: string;
  applyEndDate: string;
  "data-testid": string;
};

// 시각은 구독할 이벤트가 없다. 렌더할 때마다 지금 시각으로 다시 읽기만 한다.
const subscribeNothing = () => () => {};

/**
 * 졸업스냅 신청 버튼. 신청 마감일(한국 시각)이 지나면 링크 대신 "신청 마감"을 보여 준다.
 *
 * 마감 여부를 서버에서 정하지 않는 이유: 이 페이지는 `instant` 계약으로 정적 셸이 되고 공개 읽기는
 * 몇 시간씩 캐시된다. 서버가 정한 상태는 캐시가 살아 있는 동안 그대로 남아, 마감 뒤에도 신청
 * 링크가 보일 수 있다. 그래서 서버 HTML은 늘 "신청 가능"으로 그리고, 브라우저가 하이드레이션
 * 직후 자기 시각으로 다시 판단한다(useSyncExternalStore가 서버 값으로 하이드레이션한 뒤
 * 클라이언트 값이 다르면 곧바로 다시 그린다). 클라이언트 내비게이션으로 들어오면 첫 렌더부터
 * 클라이언트 값이다.
 */
export default function ApplyButton({
  applyUrl,
  label,
  applyEndDate,
  "data-testid": testId,
}: ApplyButtonProps) {
  const isClosed = useSyncExternalStore(
    subscribeNothing,
    () => isGraduationSnapApplyClosed(applyEndDate, Date.now()),
    () => false,
  );

  if (isClosed) {
    return (
      <span className={CLOSED_BUTTON_CLASS} data-testid={testId} data-state="closed">
        신청 마감
      </span>
    );
  }

  return (
    <a
      href={applyUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={PRIMARY_BUTTON_CLASS}
      data-testid={testId}
      data-state="open"
    >
      {label}
    </a>
  );
}
