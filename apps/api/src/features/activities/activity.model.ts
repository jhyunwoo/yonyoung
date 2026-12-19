import type { AuditActorEntity } from "../audit/audit.model";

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

export type ActivityRepository = {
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
    input: Array<
      ImageDimensionsInput & { imageUrl: string; sortOrder: number }
    >,
  ) => Promise<ActivityImageEntity[] | null>;
  updateActivityImage: (
    activityId: string,
    imageId: string,
    input: Partial<{ imageUrl: string; sortOrder: number }> &
      ImageDimensionsInput,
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
  deleteActivityImage: (
    activityId: string,
    imageId: string,
  ) => Promise<boolean>;
};
