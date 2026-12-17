import { formatKoreanDateCompact } from "@/shared/utils/date-formatters";

/** 홈 첫 화면에 고를 수 있는 전시·활동 한 줄. */
export type HomeHeroTargetOption = {
  id: string;
  title: string;
  /** 시작일(한국 날짜). 같은 제목이 해마다 있어도 구별되게 함께 보여 준다. */
  dateLabel: string;
};

/** 전시·활동 목록을 최근 것부터 고르기 쉬운 모양으로 바꾼다. */
export const toHomeHeroTargetOptions = (
  items: ReadonlyArray<{ id: string; title: string; startDate: number }>,
): HomeHeroTargetOption[] =>
  items
    .slice()
    .sort((left, right) => right.startDate - left.startDate)
    .map((item) => ({
      id: item.id,
      title: item.title,
      dateLabel: formatKoreanDateCompact(item.startDate),
    }));
