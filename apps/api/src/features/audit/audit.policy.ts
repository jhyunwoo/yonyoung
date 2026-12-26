import { can, isManagerLikeRole } from "../../shared/authorization/policy";
import type { Resource, Role } from "../../shared/authorization/types";

/**
 * 운영진이 읽기만 할 수 있는 리소스의 변경 이력은 그 리소스를 수정할 수 있는 역할에만 보여 준다.
 * 이력에는 누가 어떤 필드를 바꿨는지가 담겨, 조회 권한보다 넓은 정보를 준다.
 */
const AUDIT_RESOURCES_REQUIRING_UPDATE: Partial<Record<string, Resource>> = {
  user: "user",
  site_settings: "site_setting",
  graduation_snap: "site_setting",
  recruiting_plan: "site_setting",
};

export const canReadAuditLogs = (role: Role, resourceType: string): boolean => {
  if (!isManagerLikeRole(role)) {
    return false;
  }

  const restrictedResource = AUDIT_RESOURCES_REQUIRING_UPDATE[resourceType];
  return !restrictedResource || can(role, restrictedResource, "update");
};
