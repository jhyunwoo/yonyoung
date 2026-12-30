import {
  CORE_ROLE_VALUES,
  normalizeLegacyRole,
  ROLE_LEVELS,
  type CoreRole,
} from "@yonyoung/contracts/auth-roles";
import { buildMemberRoleLabel } from "@/features/auth/model/member-role-label";

export type MemberRoleValue = CoreRole;
export type BulkMemberRoleValue = Exclude<
  MemberRoleValue,
  "president" | "vice_president"
>;

const BULK_MEMBER_ROLE_VALUES = CORE_ROLE_VALUES.filter(
  (value): value is BulkMemberRoleValue =>
    value !== "president" && value !== "vice_president",
);

export const isMemberRoleValue = (value: unknown): value is MemberRoleValue => {
  return (
    typeof value === "string" && (CORE_ROLE_VALUES as readonly string[]).includes(value)
  );
};

export const coerceMemberRoleValue = (
  value: unknown,
  fallback: MemberRoleValue = "regular_member",
): MemberRoleValue => {
  return isMemberRoleValue(value) ? value : fallback;
};

export const isBulkMemberRoleValue = (value: unknown): value is BulkMemberRoleValue => {
  return (
    typeof value === "string" &&
    (BULK_MEMBER_ROLE_VALUES as readonly string[]).includes(value)
  );
};

export const coerceBulkMemberRoleValue = (
  value: unknown,
  fallback: BulkMemberRoleValue = "regular_member",
): BulkMemberRoleValue => {
  return isBulkMemberRoleValue(value) ? value : fallback;
};

export const MEMBER_ROLE_OPTIONS = CORE_ROLE_VALUES.map((value) => ({
  value,
  label: buildMemberRoleLabel(value),
}));

/** 역할을 주는 사람이 고를 수 있는 역할. 본인 서열까지만 줄 수 있다. */
export const buildAssignableRoleOptions = (viewerRole: string | null) =>
  MEMBER_ROLE_OPTIONS.filter(
    ({ value }) =>
      ROLE_LEVELS[value] <= ROLE_LEVELS[normalizeLegacyRole(viewerRole)],
  );

export const BULK_MEMBER_ROLE_OPTIONS = BULK_MEMBER_ROLE_VALUES.map((value) => ({
  value,
  label: buildMemberRoleLabel(value),
}));
