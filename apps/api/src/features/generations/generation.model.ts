import type { AuditActorEntity } from "../audit/audit.model";

export type GenerationEntity = {
  id: string;
  name: string;
  sortOrder: number;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
};

export type GenerationRepository = {
  listGenerations: () => Promise<GenerationEntity[]>;
  createGeneration: (input: {
    name: string;
    sortOrder: number;
    startDate: number;
    endDate: number;
  }) => Promise<GenerationEntity>;
  getGenerationById: (id: string) => Promise<GenerationEntity | null>;
  updateGeneration: (
    id: string,
    input: Partial<{
      name: string;
      sortOrder: number;
      startDate: number;
      endDate: number;
    }>,
  ) => Promise<GenerationEntity | null>;
  /** 여러 기수의 정렬 순서를 한 트랜잭션으로 바꾼다(자리 맞바꾸기 포함). */
  reorderGenerations: (
    items: { id: string; sortOrder: number }[],
  ) => Promise<
    | { status: "ok"; changedIds: string[] }
    | { status: "not_found" }
    | { status: "conflict" }
  >;
  deleteGeneration: (id: string) => Promise<boolean>;
};
