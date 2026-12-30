import { normalizeLegacyRole, ROLE_LEVELS } from "@yonyoung/contracts/auth-roles";
import { isPresidentOrVicePresidentRole } from "@/features/auth/model/auth-shared";

export const buildMemberRoleLabel = (role: string | null): string => {
  switch (role) {
    case "president":
      return "회장";
    case "vice_president":
      return "부회장";
    case "manager":
      return "부장";
    case "new_member":
      return "신입회원";
    case "associate_member":
      return "준회원";
    case "regular_member":
      return "정회원";
    case "unverified":
      return "미승인";
    default:
      return "역할 미지정";
  }
};

export const isExecutiveRole = (role: string | null): boolean => {
  return role === "president" || role === "vice_president" || role === "manager";
};

/** 화면을 보는 사람. 멤버를 고칠 수 있는지 판단할 때 쓴다. */
export type MemberViewer = { id: string; role: string | null };

/**
 * 멤버의 정보·역할·기수를 고칠 수 있는지. API의 `canManageTargetUser`와 같은 규칙이다.
 * 본인보다 서열이 낮은 사람만 고칠 수 있고, 본인은 회장단만 이 화면에서 고친다.
 */
export const canManageMember = (
  viewer: MemberViewer,
  target: { id: string; role: string | null },
): boolean => {
  if (viewer.id === target.id) {
    return isPresidentOrVicePresidentRole(viewer.role);
  }
  return (
    isExecutiveRole(viewer.role) &&
    ROLE_LEVELS[normalizeLegacyRole(target.role)] <
      ROLE_LEVELS[normalizeLegacyRole(viewer.role)]
  );
};
