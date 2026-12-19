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

export type RecruitingPlanRepository = {
  getCurrentRecruitingPlan: () => Promise<RecruitingPlanEntity | null>;
  upsertCurrentRecruitingPlan: (input: {
    title: string;
    content: string;
    promotionImageUrls: string[];
    recruitmentStartAt: Date;
    recruitmentEndAt: Date;
  }) => Promise<RecruitingPlanEntity>;
};
