import type * as HonoClientModule from "@/server/http/hono-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiUser } from "@yonyoung/contracts";

const headersMock = vi.hoisted(() => vi.fn());
const updateTagMock = vi.hoisted(() => vi.fn());
const requireSessionMock = vi.hoisted(() => vi.fn());
const getCurrentUserProfileMock = vi.hoisted(() => vi.fn());
const assertAdminWriteAccessMock = vi.hoisted(() => vi.fn());
const readCookieHeaderMock = vi.hoisted(() => vi.fn());
const honoRequestMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("next/cache", () => ({
  updateTag: updateTagMock,
}));

vi.mock("next/navigation", () => ({
  forbidden: vi.fn(() => {
    throw new Error("NEXT_FORBIDDEN");
  }),
}));

vi.mock("@/features/auth/server/auth-guard", () => ({
  serverAuthGuard: {
    requireSession: requireSessionMock,
    getCurrentUserProfile: getCurrentUserProfileMock,
  },
}));

vi.mock("@/features/dashboard/server/admin-write-access", () => ({
  assertAdminWriteAccess: assertAdminWriteAccessMock,
}));

vi.mock("@/server/http/cookie-header", () => ({
  readCookieHeader: readCookieHeaderMock,
}));

vi.mock("@/server/http/hono-client", async (importOriginal) => {
  const actual = await importOriginal<typeof HonoClientModule>();

  return {
    ...actual,
    honoRequest: honoRequestMock,
  };
});

import { updateSiteSettingsAction } from "@/features/dashboard/actions/site-settings";
import {
  bulkUpdateUsersRoleAction,
  updateUserAction,
} from "@/features/dashboard/actions/users";
import { HonoApiError } from "@/server/http/hono-client";

const createUser = (input: Partial<ApiUser> & Pick<ApiUser, "id" | "name" | "email">) =>
  ({
    id: input.id,
    name: input.name,
    email: input.email,
    image: input.image ?? null,
    showcaseImageUrls: input.showcaseImageUrls ?? [],
    familyName: input.familyName ?? null,
    givenName: input.givenName ?? null,
    college: input.college ?? null,
    department: input.department ?? null,
    studentNumber: input.studentNumber ?? null,
    phoneNumber: input.phoneNumber ?? null,
    collaborationAvailable: input.collaborationAvailable ?? false,
    personalLink: input.personalLink ?? null,
    role: input.role ?? "regular_member",
    generationId: input.generationId ?? null,
    generationIds: input.generationIds ?? [],
    createdAt: input.createdAt ?? 1,
    updatedAt: input.updatedAt ?? 1,
    updatedBy: input.updatedBy ?? null,
  }) satisfies ApiUser;

describe("features/dashboard/actions/users bulkUpdateUsersRoleAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    requireSessionMock.mockResolvedValue({
      session: {
        id: "session-1",
        userId: "user-1",
        expiresAt: Date.now() + 60_000,
      },
      user: {
        id: "user-1",
        email: "admin@example.com",
        name: "관리자",
        role: "vice_president",
      },
    });
    assertAdminWriteAccessMock.mockReturnValue(undefined);
    getCurrentUserProfileMock.mockResolvedValue(null);
    readCookieHeaderMock.mockResolvedValue("better-auth.session_token=session-token");
    headersMock.mockResolvedValue({
      get: (name: string) => {
        if (name === "x-request-id") {
          return "req-1";
        }

        if (name === "x-trace-id") {
          return "trace-1";
        }

        return null;
      },
    });
  });

  it("returns updated users on success", async () => {
    const updatedUsers = [
      createUser({
        id: "user-2",
        name: "홍길동",
        email: "user-2@example.com",
        role: "manager",
      }),
    ];
    honoRequestMock.mockResolvedValue(updatedUsers);

    const result = await bulkUpdateUsersRoleAction({
      userIds: ["user-2"],
      role: "manager",
    });

    expect(result).toEqual({
      ok: true,
      data: updatedUsers,
    });
    expect(honoRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/users/bulk-role",
        method: "PATCH",
        body: {
          userIds: ["user-2"],
          role: "manager",
        },
        requestId: "req-1",
        traceId: "trace-1",
        cookieHeader: "better-auth.session_token=session-token",
      }),
    );
    expect(updateTagMock).toHaveBeenCalledTimes(3);
  });

  it("returns a serializable failure result for api permission errors", async () => {
    honoRequestMock.mockRejectedValue(
      new HonoApiError({
        status: 403,
        code: "FORBIDDEN",
        message: "본인보다 높거나 같은 등급의 사용자는 변경할 수 없습니다.",
        requestId: "req-denied",
      }),
    );

    const result = await bulkUpdateUsersRoleAction({
      userIds: ["user-2"],
      role: "manager",
    });

    expect(result).toEqual({
      ok: false,
      errorMessage: "본인보다 높거나 같은 등급의 사용자는 변경할 수 없습니다.",
      status: 403,
      code: "FORBIDDEN",
      requestId: "req-denied",
    });
    expect(updateTagMock).not.toHaveBeenCalled();
  });

  it("returns a validation failure result for invalid site settings input", async () => {
    const result = await updateSiteSettingsAction({
      footerOpenChatUrl: "https://open.kakao.com/o/test",
      footerInstagramId: "yonyoung",
      donateAccountHolder: "연영회",
      donateBankName: "테스트은행",
      donateAccountNumber: "invalid account number!",
      footerEmail: "invalid-email",
      footerPhone: "010-1234-5678",
      footerAddress: "서울특별시 서대문구 연희로 50",
    });

    expect(result).toEqual({
      ok: false,
      errorMessage: "이메일 형식이 올바르지 않습니다.",
      status: 400,
      code: "VALIDATION_ERROR",
      requestId: null,
    });
    expect(honoRequestMock).not.toHaveBeenCalled();
    expect(updateTagMock).not.toHaveBeenCalled();
  });

  it("allows a member to update only self-profile fields without admin access", async () => {
    requireSessionMock.mockResolvedValue({
      session: {
        id: "session-member",
        userId: "user-member",
        expiresAt: Date.now() + 60_000,
      },
      user: {
        id: "user-member",
        email: "member@example.com",
        name: "일반 회원",
        role: "regular_member",
      },
    });
    honoRequestMock.mockResolvedValue(
      createUser({
        id: "user-member",
        name: "일반 회원",
        email: "member@example.com",
        familyName: "김",
      }),
    );

    await updateUserAction("user-member", {
      familyName: "김",
      role: "president",
    });

    expect(assertAdminWriteAccessMock).not.toHaveBeenCalled();
    expect(honoRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/users/user-member",
        method: "PATCH",
        body: {
          familyName: "김",
        },
      }),
    );
  });

  it("부장은 다른 멤버의 역할과 기수를 저장할 수 있다", async () => {
    requireSessionMock.mockResolvedValue({
      session: { id: "s", userId: "user-manager", expiresAt: Date.now() + 60_000 },
      user: {
        id: "user-manager",
        email: "manager@example.com",
        name: "부장",
        role: "manager",
      },
    });
    honoRequestMock.mockResolvedValue(
      createUser({ id: "user-member", name: "일반 회원", email: "member@example.com" }),
    );

    const input = { role: "regular_member" as const, generationIds: ["gen-1"] };
    const result = await updateUserAction("user-member", input);

    expect(result.ok).toBe(true);
    expect(honoRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/api/users/user-member", body: input }),
    );
  });

  it("승인된 회원의 프로필 수정은 공개 작가 캐시까지 비운다", async () => {
    requireSessionMock.mockResolvedValue({
      session: { id: "s", userId: "user-member", expiresAt: Date.now() + 60_000 },
      user: {
        id: "user-member",
        email: "member@example.com",
        name: "일반 회원",
        role: "regular_member",
      },
    });
    honoRequestMock.mockResolvedValue(
      createUser({ id: "user-member", name: "일반 회원", email: "member@example.com" }),
    );

    await updateUserAction("user-member", { familyName: "김" });

    expect(updateTagMock.mock.calls.map(([tag]) => tag)).toContain(
      "public:photographers",
    );
  });

  it("승인 대기 사용자의 프로필 수정은 공개 캐시를 비우지 않는다", async () => {
    requireSessionMock.mockResolvedValue({
      session: { id: "s", userId: "user-pending", expiresAt: Date.now() + 60_000 },
      user: {
        id: "user-pending",
        email: "pending@example.com",
        name: "대기",
        role: "unverified",
      },
    });
    honoRequestMock.mockResolvedValue(
      createUser({
        id: "user-pending",
        name: "대기",
        email: "pending@example.com",
        role: "unverified",
      }),
    );

    await updateUserAction("user-pending", { familyName: "김" });

    expect(updateTagMock.mock.calls.map(([tag]) => tag)).toEqual(["admin:users"]);
  });

  it("forbids a member from updating another user's profile", async () => {
    requireSessionMock.mockResolvedValue({
      session: {
        id: "session-member",
        userId: "user-member",
        expiresAt: Date.now() + 60_000,
      },
      user: {
        id: "user-member",
        email: "member@example.com",
        name: "일반 회원",
        role: "regular_member",
      },
    });
    getCurrentUserProfileMock.mockResolvedValue({ id: "profile-member" });

    await expect(
      updateUserAction("another-user", {
        familyName: "김",
      }),
    ).rejects.toThrow("NEXT_FORBIDDEN");
    expect(honoRequestMock).not.toHaveBeenCalled();
  });
});
