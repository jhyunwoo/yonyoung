import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";
import type {
  ApiHomeHeroItem,
  ApiHomeHeroType,
} from "@yonyoung/contracts/site-settings";
import type { PageViewDevice, PageViewType } from "../../features/page-views/page-view-target";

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

export type AuditResourceType =
  | "generation"
  | "activity"
  | "exhibition"
  | "linktree"
  | "linktree_item"
  | "user"
  | "attachment"
  | "site_settings"
  | "graduation_snap";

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

/** 세부 이미지 쓰기 입력에 선택적으로 포함되는 원본 픽셀 크기 (측정 실패 시 생략) */
export type ImageDimensionsInput = {
  width?: number;
  height?: number;
};

export type ActivityImageEntity = {
  id: string;
  activityId: string;
  imageUrl: string;
  sortOrder: number;
  /** 업로드 시 측정한 원본 가로 픽셀 (측정 도입 전 레거시 행은 null) */
  width: number | null;
  /** 업로드 시 측정한 원본 세로 픽셀 (측정 도입 전 레거시 행은 null) */
  height: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ActivityEntity = {
  id: string;
  title: string;
  description: string;
  startDate: Date;
  endDate: Date;
  coverImageUrl: string;
  generationId: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
  detailImages: ActivityImageEntity[];
};

export type ExhibitionImageEntity = {
  id: string;
  exhibitionId: string;
  imageUrl: string;
  sortOrder: number;
  /** 업로드 시 측정한 원본 가로 픽셀 (측정 도입 전 레거시 행은 null) */
  width: number | null;
  /** 업로드 시 측정한 원본 세로 픽셀 (측정 도입 전 레거시 행은 null) */
  height: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ExhibitionEntity = {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  generationId: string;
  place: string;
  placeAddress: string | null;
  coverImageUrl: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: AuditActorEntity | null;
  detailImages: ExhibitionImageEntity[];
};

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

export type AttachmentScope = "activity" | "site_donate";

/** 파일 첨부(fileUrl 세트)와 외부 링크(linkUrl) 중 정확히 하나만 값이 채워진다. */
export type AttachmentEntity = {
  id: string;
  scope: AttachmentScope;
  resourceId: string | null;
  title: string;
  fileUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  linkUrl: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateAttachmentInput = {
  scope: AttachmentScope;
  resourceId: string | null;
  title: string;
  fileUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  linkUrl: string | null;
  sortOrder: number;
};

export type SiteSettingsEntity = {
  footerOpenChatUrl: string;
  footerInstagramId: string;
  footerEmail: string;
  footerPhone: string;
  footerAddress: string;
  donateBankName: string;
  donateAccountNumber: string;
  donateAccountHolder: string;
  homeHeroType: ApiHomeHeroType;
  /** homeHeroType 이 activity 일 때 고른 활동 id, 아니면 null */
  homeHeroTargetId: string | null;
  /** homeHeroType 이 exhibition 일 때 고른 전시 id 목록(보여 줄 순서대로), 아니면 빈 목록 */
  homeHeroExhibitionIds: string[];
  /** homeHeroType 이 custom 일 때 고른 전시·활동·졸업스냅 목록(보여 줄 순서대로), 아니면 빈 목록 */
  homeHeroItems: ApiHomeHeroItem[];
};

export type RecruitingPlanEntity = {
  year: number;
  title: string;
  content: string;
  promotionImageUrls: string[];
  recruitmentStartAt: Date;
  recruitmentEndAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

/** 졸업스냅 페이지 내용. 저장 형식은 응답 계약과 같다(행이 없으면 기본 문구). */
export type GraduationSnapEntity = ApiGraduationSnap;
/** 졸업스냅 수정에서 바꿀 수 있는 항목. version 은 저장소가 올린다. */
export type GraduationSnapUpdate = Partial<Omit<GraduationSnapEntity, "version">>;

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
  | "activity"
  | "exhibition"
  | "linktree"
  | "linktree_item";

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

export type AdminDashboardStatsEntity = {
  usersTotal: number;
  unverifiedUsersTotal: number;
  generationsTotal: number;
  selectedGenerationMembersTotal: number;
  selectedGenerationActivitiesTotal: number;
  selectedGenerationExhibitionsTotal: number;
  linktreeLinksTotal: number;
};

export type PageViewStatsEntity = {
  totalViews: number;
  homeViews: number;
  activityViews: number;
  exhibitionViews: number;
  noticeViews: number;
  topActivities: Array<{ resourceId: string; count: number }>;
  topExhibitions: Array<{ resourceId: string; count: number }>;
  dailyTrend: Array<{ date: string; count: number }>;
};

export type DashboardPageViewStatsEntity = {
  today: {
    count: number;
    prevCount: number; // yesterday
  };
  thisWeek: {
    count: number;
    prevCount: number; // last week
  };
  dailyTrend: Array<{
    date: string;
    count: number;
  }>;
};

export type PageViewGranularity = "day" | "week" | "month";

/** 날짜는 모두 KST 기준 `YYYY-MM-DD`이며 양 끝을 포함한다. */
export type PageViewAnalyticsRange = {
  from: string;
  to: string;
  days: number;
  granularity: PageViewGranularity;
  previous: { from: string; to: string };
};

export type PageViewAnalyticsEntity = {
  range: {
    from: string;
    to: string;
    days: number;
    granularity: PageViewGranularity;
  };
  previousRange: { from: string; to: string };
  summary: {
    totalViews: number;
    prevTotalViews: number;
    dailyAverage: number;
    peak: { date: string; count: number } | null;
    entries: number;
    prevEntries: number;
  };
  trend: Array<{ bucket: string; views: number; prevViews: number }>;
  byPageType: Array<{ pageType: PageViewType; views: number }>;
  topActivities: Array<{ resourceId: string; title: string; views: number }>;
  topExhibitions: Array<{ resourceId: string; title: string; views: number }>;
  /** weekday는 월요일이 0, 일요일이 6이다. */
  weekdays: Array<{ weekday: number; averageViews: number }>;
  referrers: Array<{ host: string; entries: number }>;
  devices: Array<{ device: PageViewDevice; entries: number }>;
  entriesTrackedSince: string | null;
};

export type AnalyticsEventRow = {
  id: string;
  visitorId: string;
  sessionId: string;
  visitedAt: number;
  pageType: PageViewType;
  resourceId: string;
  referrerHost: string | null;
  device: PageViewDevice;
  isMember: boolean;
  engagedMs: number | null;
};

export type NewAnalyticsEvent = Omit<AnalyticsEventRow, "engagedMs">;

export type InsightsSegment = {
  audience: "all" | "external" | "member";
  device: "all" | PageViewDevice;
  /** "all" | "direct" | "other" | 정규화된 호스트명 */
  referrer: string;
  landing: "all" | PageViewType;
};

export type InsightsCore = {
  views: number;
  visitors: number;
  sessions: number;
  pagesPerSession: number;
  avgSessionMs: number;
  /** 0..1 */
  bounceRate: number;
};

export type DepthBucket = "1" | "2" | "3" | "4" | "5+";
export type DurationBucket =
  "<10s" | "10-30s" | "30s-1m" | "1-3m" | "3-10m" | "10m+";

export type VisitorInsightsEntity = {
  range: {
    from: string;
    to: string;
    days: number;
    granularity: PageViewGranularity;
  };
  previousRange: { from: string; to: string };
  eventsTrackedSince: string | null;
  segmented: boolean;
  /** 이벤트가 읽기 상한을 넘어 최신 것만 집계했는지 */
  truncated: boolean;
  summary: InsightsCore & {
    unmeasuredSessions: number;
    newVisitors: number;
    returningVisitors: number;
    prev: InsightsCore;
  };
  trend: Array<{
    bucket: string;
    views: number;
    visitors: number;
    sessions: number;
    avgSessionMs: number;
    newVisitors: number;
    returningVisitors: number;
    prevViews: number;
    prevVisitors: number;
    prevSessions: number;
    prevAvgSessionMs: number;
    collected: boolean;
  }>;
  hourly: Array<{ weekday: number; hour: number; views: number }>;
  referrerFlow: Array<{
    referrer: string;
    landing: PageViewType;
    sessions: number;
  }>;
  pathFlow: Array<{
    step: 1 | 2;
    from: PageViewType;
    to: PageViewType | "exit";
    sessions: number;
  }>;
  content: Array<{
    pageType: PageViewType;
    resourceId: string;
    title: string | null;
    views: number;
    visitors: number;
    avgEngagedMs: number | null;
    entries: number;
    bounceRate: number | null;
  }>;
  devices: Array<{ device: PageViewDevice; sessions: number }>;
  audience: { member: number; external: number };
  depth: Array<{ bucket: DepthBucket; sessions: number }>;
  duration: Array<{ bucket: DurationBucket; sessions: number }>;
  cohorts: Array<{
    week: string;
    size: number;
    retention: Array<number | null>;
  }>;
  referrerOptions: string[];
};

export type DataService = {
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

  listActivities: (generationId?: string) => Promise<ActivityEntity[]>;
  listPublicActivities: () => Promise<ActivityEntity[]>;
  createActivity: (input: {
    title: string;
    description: string;
    startDate: number;
    endDate: number;
    coverImageUrl: string;
    generationId: string;
  }) => Promise<ActivityEntity>;
  getActivityById: (id: string) => Promise<ActivityEntity | null>;
  updateActivity: (
    id: string,
    input: Partial<{
      title: string;
      description: string;
      startDate: number;
      endDate: number;
      coverImageUrl: string;
      generationId: string;
    }>,
  ) => Promise<ActivityEntity | null>;
  deleteActivity: (id: string) => Promise<boolean>;
  addActivityImage: (
    activityId: string,
    input: ImageDimensionsInput & { imageUrl: string; sortOrder: number },
  ) => Promise<ActivityImageEntity | null>;
  addActivityImages: (
    activityId: string,
    input: Array<ImageDimensionsInput & { imageUrl: string; sortOrder: number }>,
  ) => Promise<ActivityImageEntity[] | null>;
  updateActivityImage: (
    activityId: string,
    imageId: string,
    input: Partial<{ imageUrl: string; sortOrder: number }> & ImageDimensionsInput,
  ) => Promise<ActivityImageEntity | null>;
  updateActivityImages: (
    activityId: string,
    input: Array<
      ImageDimensionsInput & {
        imageId: string;
        imageUrl?: string;
        sortOrder?: number;
      }
    >,
  ) => Promise<ActivityImageEntity[] | null>;
  deleteActivityImage: (activityId: string, imageId: string) => Promise<boolean>;

  listExhibitions: (generationId?: string) => Promise<ExhibitionEntity[]>;
  listPublicExhibitions: () => Promise<ExhibitionEntity[]>;
  createExhibition: (input: {
    title: string;
    startDate: number;
    endDate: number;
    generationId: string;
    place: string;
    placeAddress?: string | null;
    coverImageUrl: string;
    description: string;
  }) => Promise<ExhibitionEntity>;
  getExhibitionById: (id: string) => Promise<ExhibitionEntity | null>;
  updateExhibition: (
    id: string,
    input: Partial<{
      title: string;
      startDate: number;
      endDate: number;
      generationId: string;
      place: string;
      placeAddress: string | null;
      coverImageUrl: string;
      description: string;
    }>,
  ) => Promise<ExhibitionEntity | null>;
  deleteExhibition: (id: string) => Promise<boolean>;
  addExhibitionImage: (
    exhibitionId: string,
    input: ImageDimensionsInput & { imageUrl: string; sortOrder: number },
  ) => Promise<ExhibitionImageEntity | null>;
  addExhibitionImages: (
    exhibitionId: string,
    input: Array<ImageDimensionsInput & { imageUrl: string; sortOrder: number }>,
  ) => Promise<ExhibitionImageEntity[] | null>;
  updateExhibitionImage: (
    exhibitionId: string,
    imageId: string,
    input: Partial<{ imageUrl: string; sortOrder: number }> & ImageDimensionsInput,
  ) => Promise<ExhibitionImageEntity | null>;
  updateExhibitionImages: (
    exhibitionId: string,
    input: Array<
      ImageDimensionsInput & {
        imageId: string;
        imageUrl?: string;
        sortOrder?: number;
      }
    >,
  ) => Promise<ExhibitionImageEntity[] | null>;
  deleteExhibitionImage: (
    exhibitionId: string,
    imageId: string,
  ) => Promise<boolean>;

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

  listAttachments: (
    scope: AttachmentScope,
    resourceId: string | null,
  ) => Promise<AttachmentEntity[]>;
  getAttachmentById: (id: string) => Promise<AttachmentEntity | null>;
  addAttachment: (
    input: CreateAttachmentInput,
  ) => Promise<AttachmentEntity | null>;
  updateAttachment: (
    id: string,
    input: Partial<{ title: string; sortOrder: number }>,
  ) => Promise<AttachmentEntity | null>;
  deleteAttachment: (id: string) => Promise<boolean>;

  getSiteSettings: () => Promise<SiteSettingsEntity>;
  updateSiteSettings: (
    input: Partial<{
      footerOpenChatUrl: string;
      footerInstagramId: string;
      footerEmail: string;
      footerPhone: string;
      footerAddress: string;
      donateBankName: string;
      donateAccountNumber: string;
      donateAccountHolder: string;
      homeHeroType: ApiHomeHeroType;
      homeHeroTargetId: string | null;
      homeHeroExhibitionIds: string[];
      homeHeroItems: ApiHomeHeroItem[];
    }>,
  ) => Promise<{
    /** 저장 직후 값 */
    settings: SiteSettingsEntity;
    /** 같은 트랜잭션에서 실제로 값이 바뀐 항목 (감사 로그용) */
    changedFields: (keyof SiteSettingsEntity)[];
  }>;

  getCurrentRecruitingPlan: () => Promise<RecruitingPlanEntity | null>;
  upsertCurrentRecruitingPlan: (input: {
    title: string;
    content: string;
    promotionImageUrls: string[];
    recruitmentStartAt: Date;
    recruitmentEndAt: Date;
  }) => Promise<RecruitingPlanEntity>;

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
  getAdminDashboardStats: (generationSortOrder: number | null) => Promise<AdminDashboardStatsEntity>;
  isActiveViewResource: (
    pageType: PageViewType,
    resourceId: string | undefined,
  ) => Promise<boolean>;
  /** 오늘(KST) 기록된 전체 조회수. */
  getTodayPageViewTotal: () => Promise<number>;
  recordPageView: (
    pageType: PageViewType,
    resourceId: string | undefined,
  ) => Promise<void>;
  recordPageViewEntry: (input: {
    referrerHost: string;
    device: PageViewDevice;
  }) => Promise<void>;
  recordAnalyticsEvent: (event: NewAnalyticsEvent) => Promise<void>;
  recordEngagement: (input: {
    pageviewId: string;
    visitorId: string;
    engagedMs: number;
    nowMs: number;
  }) => Promise<void>;
  getPageViewStats: () => Promise<PageViewStatsEntity>;
  getDashboardPageViewStats: () => Promise<DashboardPageViewStatsEntity>;
  getPageViewAnalytics: (
    range: PageViewAnalyticsRange,
  ) => Promise<PageViewAnalyticsEntity>;
  getVisitorInsights: (range: PageViewAnalyticsRange, segment: InsightsSegment) =>
  Promise<VisitorInsightsEntity>;
  deleteUser: (id: string) => Promise<boolean>;
};

export type PresignService = {
  issuePresignedPutUrl: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
    /** 객체 키의 무작위 부분. 생략하면 새로 만든다. */
    fileId?: string;
  }) => Promise<{
    uploadUrl: string;
    objectKey: string;
    publicUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  initiateMultipartUpload: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
  }) => Promise<{
    uploadId: string;
    objectKey: string;
    publicUrl: string;
    partSize: number;
    maxPartNumber: number;
  }>;
  issueMultipartUploadPartUrl: (input: {
    uploadId: string;
    objectKey: string;
    partNumber: number;
    contentLength: number;
  }) => Promise<{
    uploadUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  completeMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }) => Promise<{
    objectKey: string;
    publicUrl: string;
  }>;
  abortMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
  }) => Promise<void>;
};
