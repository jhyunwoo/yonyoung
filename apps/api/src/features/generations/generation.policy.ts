import { isManagerLikeRole } from "../../shared/authorization/policy";
import type { Role } from "../../shared/authorization/types";
import type { UserEntity } from "../users/user.model";

/** 소속과 관계없이 모든 기수의 멤버를 볼 수 있는지. */
export const canReadGenerationMembers = (role: Role): boolean =>
  isManagerLikeRole(role);

export const readGenerationIdSet = (input: {
  generationId: string | null;
  generationIds?: string[];
}): Set<string> => {
  const ids = new Set<string>();
  for (const generationId of input.generationIds ?? []) {
    if (typeof generationId === "string" && generationId.length > 0) {
      ids.add(generationId);
    }
  }

  if (typeof input.generationId === "string" && input.generationId.length > 0) {
    ids.add(input.generationId);
  }

  return ids;
};

const readMemberSortName = (member: {
  familyName: string | null;
  givenName: string | null;
  name: string;
}): string => {
  const familyName = member.familyName?.trim() ?? "";
  const givenName = member.givenName?.trim() ?? "";
  if (familyName.length > 0 && givenName.length > 0) {
    return `${familyName}${givenName}`;
  }

  return member.name.trim();
};

type GenerationMemberSource = Pick<
  UserEntity,
  | "id"
  | "name"
  | "image"
  | "familyName"
  | "givenName"
  | "department"
  | "collaborationAvailable"
  | "personalLink"
  | "role"
>;

export const toSortedGenerationMembers = <T extends GenerationMemberSource>(
  generationId: string,
  candidates: T[],
) =>
  candidates
    .map((candidate) => ({
      id: candidate.id,
      generationId,
      name: candidate.name,
      image: candidate.image,
      familyName: candidate.familyName,
      givenName: candidate.givenName,
      department: candidate.department,
      collaborationAvailable: candidate.collaborationAvailable,
      personalLink: candidate.personalLink,
      role: candidate.role,
    }))
    .sort((left, right) =>
      readMemberSortName(left).localeCompare(readMemberSortName(right), "ko"),
    );
