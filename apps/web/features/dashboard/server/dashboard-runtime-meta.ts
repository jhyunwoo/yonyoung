import "server-only";

export type DashboardRuntimeProjectMeta = {
  version: string;
  updatedAt: number | null;
};

export type DashboardRuntimeMeta = {
  web: DashboardRuntimeProjectMeta;
  api: DashboardRuntimeProjectMeta;
};

/** vite.config.ts가 빌드할 때 scripts/dashboard-build-meta.ts 의 readDashboardBuildMeta 결과로 바꿔 넣는 값. */
declare const __YONYOUNG_BUILD_META__: DashboardRuntimeMeta | undefined;

const UNKNOWN_META: DashboardRuntimeMeta = {
  web: { version: "unknown", updatedAt: null },
  api: { version: "unknown", updatedAt: null },
};

/** 값은 빌드마다 고정이다. 빌드 값이 없으면(테스트·dev) unknown/null을 돌려준다. */
export const readDashboardRuntimeMeta = async (): Promise<DashboardRuntimeMeta> =>
  typeof __YONYOUNG_BUILD_META__ === "undefined" ? UNKNOWN_META : __YONYOUNG_BUILD_META__;
