export type AuditResourceType =
  | "generation"
  | "activity"
  | "exhibition"
  | "linktree"
  | "linktree_item"
  | "user"
  | "attachment"
  | "site_settings"
  | "graduation_snap"
  | "recruiting_plan";

export type AuditAction = "create" | "update" | "delete";

export type AuditActorEntity = {
  id: string;
  name: string;
  familyName: string | null;
  givenName: string | null;
  role: string | null;
};

export type AuditLogEntity = {
  id: string;
  resourceType: AuditResourceType;
  resourceId: string;
  action: AuditAction;
  actor: AuditActorEntity | null;
  changedFields: string[];
  createdAt: Date;
};

export type AuditRepository = {
  createAuditLog: (input: {
    resourceType: AuditResourceType;
    resourceId: string;
    action: AuditAction;
    actorId: string | null;
    actorName: string;
    actorRole: string | null;
    changedFields: string[];
  }) => Promise<void>;
  listAuditLogs: (
    resourceType: AuditResourceType,
    resourceId: string,
    limit: number,
  ) => Promise<AuditLogEntity[]>;
  getLatestAuditActor: (
    resourceType: AuditResourceType,
    resourceId: string,
  ) => Promise<AuditActorEntity | null>;
  listLatestAuditActors: (
    resourceType: AuditResourceType,
    resourceIds: string[],
  ) => Promise<Record<string, AuditActorEntity | null>>;
};
