import type {
  ApiActivity,
  ApiAttachment,
  ApiAuditLog,
  ApiExhibition,
  ApiGeneration,
  ApiLinktree,
  ApiRecruitingPlan,
  ApiSiteSettings,
  ApiUser,
} from "@yonyoung/contracts";
import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";

export type MockRole =
  "guest" | "unverified" | "member" | "manager" | "vice_president" | "president";

export type MockUploadObject = {
  objectKey: string;
  publicUrl: string;
  uploaded: boolean;
  contentType: string;
  fileSize: number;
};

export type MockState = {
  users: ApiUser[];
  generations: ApiGeneration[];
  activities: ApiActivity[];
  attachments: ApiAttachment[];
  exhibitions: ApiExhibition[];
  linktrees: ApiLinktree[];
  recruitingPlan: ApiRecruitingPlan | null;
  siteSettings: ApiSiteSettings;
  graduationSnap: ApiGraduationSnap;
  uploads: Record<string, MockUploadObject>;
  auditLogs: ApiAuditLog[];
};

export type MockSessionUser = Pick<
  ApiUser,
  | "id"
  | "email"
  | "name"
  | "image"
  | "familyName"
  | "givenName"
  | "college"
  | "department"
  | "studentNumber"
  | "phoneNumber"
  | "collaborationAvailable"
  | "personalLink"
  | "role"
  | "generationId"
  | "generationIds"
>;
