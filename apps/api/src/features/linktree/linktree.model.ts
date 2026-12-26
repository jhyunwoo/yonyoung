import type { AuditActorEntity } from "../audit/audit.model";

/**
 * 목록은 페이지 없이 전부 돌려주고 링크 45개마다 D1 조회가 늘어난다. 공개 링크 페이지가
 * 요청당 조회 한도에 걸려 멈추지 않게 전체 개수를 묶는다.
 */
export const MAX_LINKTREES = 100;
export const MAX_LINKTREE_ITEMS = 500;

export class LinktreeLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinktreeLimitError";
  }
}

export type LinktreeItemEntity = {
  id: string;
  linktreeId: string;
  name: string;
  link: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
};

export type LinktreeEntity = {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
  items: LinktreeItemEntity[];
};

export type LinktreeRepository = {
  listLinktrees: () => Promise<LinktreeEntity[]>;
  createLinktree: (input: { name: string }) => Promise<LinktreeEntity>;
  getLinktreeById: (id: string) => Promise<LinktreeEntity | null>;
  updateLinktree: (
    id: string,
    input: Partial<{ name: string }>,
  ) => Promise<LinktreeEntity | null>;
  deleteLinktree: (id: string) => Promise<boolean>;
  addLinktreeItem: (
    linktreeId: string,
    input: { name: string; link: string },
  ) => Promise<LinktreeItemEntity | null>;
  updateLinktreeItem: (
    linktreeId: string,
    itemId: string,
    input: Partial<{ name: string; link: string }>,
  ) => Promise<LinktreeItemEntity | null>;
  deleteLinktreeItem: (linktreeId: string, itemId: string) => Promise<boolean>;
};
