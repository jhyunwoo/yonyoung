import type { AuditActorEntity } from "../audit/audit.model";
import type { ImageDimensionsInput } from "../activities/activity.model";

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

export type ExhibitionRepository = {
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
    input: Array<
      ImageDimensionsInput & { imageUrl: string; sortOrder: number }
    >,
  ) => Promise<ExhibitionImageEntity[] | null>;
  updateExhibitionImage: (
    exhibitionId: string,
    imageId: string,
    input: Partial<{ imageUrl: string; sortOrder: number }> &
      ImageDimensionsInput,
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
};
