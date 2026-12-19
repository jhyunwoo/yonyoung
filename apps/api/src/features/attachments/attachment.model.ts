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

export type AttachmentRepository = {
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
};
