export type AdminDashboardStatsEntity = {
  usersTotal: number;
  unverifiedUsersTotal: number;
  generationsTotal: number;
  selectedGenerationMembersTotal: number;
  selectedGenerationActivitiesTotal: number;
  selectedGenerationExhibitionsTotal: number;
  linktreeLinksTotal: number;
};

export type DashboardReadRepository = {
  getAdminDashboardStats: (
    generationSortOrder: number | null,
  ) => Promise<AdminDashboardStatsEntity>;
};
