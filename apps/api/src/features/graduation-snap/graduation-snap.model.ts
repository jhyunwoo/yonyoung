import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";

/** 졸업스냅 페이지 내용. 저장 형식은 응답 계약과 같다(행이 없으면 기본 문구). */
export type GraduationSnapEntity = ApiGraduationSnap;
/** 졸업스냅 수정에서 바꿀 수 있는 항목. version 은 저장소가 올린다. */
export type GraduationSnapUpdate = Partial<
  Omit<GraduationSnapEntity, "version">
>;

export type GraduationSnapRepository = {
  getGraduationSnap: () => Promise<GraduationSnapEntity>;
  /**
   * 저장된 version 이 expectedVersion 과 같을 때만 저장한다(0 = 아직 행이 없음).
   * 다르면 아무것도 바꾸지 않고 `{ status: "conflict" }` 다.
   */
  updateGraduationSnap: (
    input: GraduationSnapUpdate,
    expectedVersion: number,
  ) => Promise<
    | {
        status: "saved";
        /** 저장 직후 값 */
        content: GraduationSnapEntity;
        /** 같은 트랜잭션에서 읽은 저장 직전 값 (지운 업로드 파일 정리용) */
        previous: GraduationSnapEntity;
        /** 같은 트랜잭션에서 실제로 값이 바뀐 항목 (감사 로그용) */
        changedFields: (keyof GraduationSnapUpdate)[];
      }
    | { status: "conflict" }
  >;
};
