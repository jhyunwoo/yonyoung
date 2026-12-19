import type { AuditAction, AuditActorEntity } from "../audit/audit.model";

export type UserEntity = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  showcaseImageUrls: string[];
  familyName: string | null;
  givenName: string | null;
  college: string | null;
  department: string | null;
  studentNumber: string | null;
  phoneNumber: string | null;
  collaborationAvailable: boolean;
  personalLink: string | null;
  role: string | null;
  generationId: string | null;
  generationIds?: string[];
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
};

export type UserResourceHistoryResourceType =
  "activity" | "exhibition" | "linktree" | "linktree_item";

export type UserResourceHistoryItemEntity = {
  id: string;
  resourceType: UserResourceHistoryResourceType;
  resourceId: string;
  resourceTitle: string | null;
  action: AuditAction;
  changedFields: string[];
  isDeleted: boolean;
  generationId: string | null;
  linktreeId: string | null;
  createdAt: Date;
};

export type UserResourceHistoryEntity = {
  items: UserResourceHistoryItemEntity[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type UserRepository = {
  listUsers: () => Promise<UserEntity[]>;
  listUsersByIds: (userIds: string[]) => Promise<UserEntity[]>;
  listUsersByGenerationIds: (generationIds: string[]) => Promise<UserEntity[]>;
  countUsersByRole: (role: string) => Promise<number>;
  getUserById: (id: string) => Promise<UserEntity | null>;
  listUserResourceHistory: (input: {
    userId: string;
    page: number;
    pageSize: number;
    action?: AuditAction;
  }) => Promise<UserResourceHistoryEntity>;
  updateUser: (
    id: string,
    input: Partial<{
      name: string;
      image: string | null;
      showcaseImageUrls: string[];
      familyName: string | null;
      givenName: string | null;
      college: string | null;
      department: string | null;
      studentNumber: string | null;
      phoneNumber: string | null;
      collaborationAvailable: boolean;
      personalLink: string | null;
      role: string;
      generationIds: string[];
      generationId: string | null;
    }>,
  ) => Promise<UserEntity | null>;
  bulkUpdateUsersRole: (input: {
    userIds: string[];
    role: string;
  }) => Promise<UserEntity[]>;
  deleteUser: (id: string) => Promise<boolean>;
};
