import { describe, expect, it, vi } from "vitest";
import {
  createActor,
  createDataServiceMock,
  createGraduationSnap,
  createTestApp,
  createUser,
  IDs,
} from "./test-helpers";

const signedUrl = (key: string) =>
  `https://yonyoung.example/api/public/media/${key}?sig=abc`;

const KEYS = {
  cover: "activities/user-1/cover/aaaa-cover.jpg",
  newCover: "activities/user-1/cover/bbbb-cover.jpg",
  detail: "activities/user-1/detail/cccc-detail.jpg",
  inline: "activities/user-1/detail/dddd-inline.jpg",
  attachment: "site/user-1/file/eeee-doc.pdf",
  profile: "users/user-2/profile/ffff-me.jpg",
  showcaseKept: `users/${IDs.member}/profile/gggg-kept.jpg`,
  showcaseRemoved: `users/${IDs.member}/profile/hhhh-removed.jpg`,
};

const ACTIVITY_ID = "20000000-0000-4000-8000-000000000001";
const IMAGE_ID = "21000000-0000-4000-8000-000000000001";
const ATTACHMENT_ID = "30000000-0000-4000-8000-000000000001";
const NOW = new Date("2031-01-01T00:00:00.000Z");

const activity = (overrides: Record<string, unknown> = {}) => ({
  id: ACTIVITY_ID,
  title: "출사",
  description: `<p><img src="${signedUrl(KEYS.inline)}"></p>`,
  startDate: NOW,
  endDate: NOW,
  coverImageUrl: signedUrl(KEYS.cover),
  generationId: IDs.generation,
  createdAt: NOW,
  updatedAt: NOW,
  updatedBy: null,
  detailImages: [
    {
      id: IMAGE_ID,
      activityId: ACTIVITY_ID,
      imageUrl: signedUrl(KEYS.detail),
      sortOrder: 0,
      width: null,
      height: null,
    },
  ],
  ...overrides,
});

const createCleanupApp = (
  role: Parameters<typeof createActor>[0],
  actorId: string,
  dataService: Parameters<typeof createDataServiceMock>[0],
) => {
  const deleteUnreferencedUploads = vi.fn(
    async (_c: unknown, _keys: readonly string[]) => undefined,
  );
  const app = createTestApp({
    actor: createActor(role, actorId),
    dataService: createDataServiceMock(dataService),
    overrides: { deleteUnreferencedUploads },
  });
  const cleanedKeys = () =>
    deleteUnreferencedUploads.mock.calls
      .flatMap(([, keys]) => [...keys])
      .sort();
  return { app, deleteUnreferencedUploads, cleanedKeys };
};

describe("삭제·교체된 업로드 파일의 즉시 정리", () => {
  it("활동을 지우면 커버·본문·세부 이미지·첨부파일을 정리 대상으로 넘긴다", async () => {
    const { app, cleanedKeys } = createCleanupApp("manager", IDs.manager, {
      getActivityById: async () => activity() as never,
      listAttachments: async () =>
        [{ fileUrl: signedUrl(KEYS.attachment) }] as never,
      deleteActivity: async () => true,
    });

    const response = await app.request(`/api/activities/${ACTIVITY_ID}`, {
      method: "DELETE",
    });

    expect(response.status).toBe(204);
    expect(cleanedKeys()).toEqual(
      [KEYS.cover, KEYS.inline, KEYS.detail, KEYS.attachment].sort(),
    );
  });

  it("커버를 교체하면 이전 커버만 정리 대상으로 넘긴다", async () => {
    const { app, cleanedKeys } = createCleanupApp("manager", IDs.manager, {
      getActivityById: async () => activity() as never,
      updateActivity: async () =>
        activity({ coverImageUrl: signedUrl(KEYS.newCover) }) as never,
    });

    const response = await app.request(`/api/activities/${ACTIVITY_ID}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ coverImageUrl: signedUrl(KEYS.newCover) }),
    });

    expect(response.status).toBe(200);
    expect(cleanedKeys()).toEqual([KEYS.cover]);
  });

  it("파일과 무관한 수정은 정리를 건너뛴다", async () => {
    const getActivityById = vi.fn(async () => activity() as never);
    const { app, deleteUnreferencedUploads } = createCleanupApp(
      "manager",
      IDs.manager,
      {
        getActivityById,
        updateActivity: async () => activity({ title: "새 제목" }) as never,
      },
    );

    const response = await app.request(`/api/activities/${ACTIVITY_ID}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "새 제목" }),
    });

    expect(response.status).toBe(200);
    expect(getActivityById).not.toHaveBeenCalled();
    expect(deleteUnreferencedUploads).not.toHaveBeenCalled();
  });

  it("세부 이미지를 지우면 그 활동의 파일을 정리 대상으로 넘긴다", async () => {
    const { app, cleanedKeys } = createCleanupApp("manager", IDs.manager, {
      getActivityById: async () => activity() as never,
      deleteActivityImage: async () => true,
    });

    const response = await app.request(
      `/api/activities/${ACTIVITY_ID}/images/${IMAGE_ID}`,
      { method: "DELETE" },
    );

    expect(response.status).toBe(204);
    expect(cleanedKeys()).toContain(KEYS.detail);
  });

  it("첨부파일을 지우면 그 파일을 정리 대상으로 넘긴다", async () => {
    const { app, cleanedKeys } = createCleanupApp("president", IDs.president, {
      getAttachmentById: async () =>
        ({
          id: ATTACHMENT_ID,
          scope: "site_donate",
          resourceId: null,
          fileUrl: signedUrl(KEYS.attachment),
        }) as never,
      deleteAttachment: async () => true,
    });

    const response = await app.request(`/api/attachments/${ATTACHMENT_ID}`, {
      method: "DELETE",
    });

    expect(response.status).toBe(204);
    expect(cleanedKeys()).toEqual([KEYS.attachment]);
  });

  it("대표 사진을 빼면 빠진 사진만 정리 대상으로 넘긴다", async () => {
    const member = {
      id: IDs.member,
      role: "regular_member",
      image: signedUrl(KEYS.profile),
      showcaseImageUrls: [
        signedUrl(KEYS.showcaseKept),
        signedUrl(KEYS.showcaseRemoved),
      ],
    };
    const { app, cleanedKeys } = createCleanupApp(
      "regular_member",
      IDs.member,
      {
        getUserById: async () => member as never,
        updateUser: async () =>
          ({
            ...member,
            showcaseImageUrls: [signedUrl(KEYS.showcaseKept)],
          }) as never,
      },
    );

    const response = await app.request(`/api/users/${IDs.member}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        showcaseImageUrls: [signedUrl(KEYS.showcaseKept)],
      }),
    });

    expect(response.status).toBe(200);
    expect(cleanedKeys()).toEqual([KEYS.showcaseRemoved]);
  });

  describe("본인 프로필 수정", () => {
    const ownKey = (token: string) => `users/${IDs.member}/profile/${token}`;
    const patchOwnImage = async (
      currentImage: string,
      env: Record<string, unknown> = {},
    ) => {
      const member = {
        ...createUser({ id: IDs.member, role: "unverified" }),
        image: currentImage,
        showcaseImageUrls: [],
      };
      const { app, cleanedKeys } = createCleanupApp("unverified", IDs.member, {
        getUserById: async () => member as never,
        updateUser: async () => ({ ...member, image: null }) as never,
      });
      const response = await app.request(
        `/api/users/${IDs.member}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image: null }),
        },
        env,
      );
      expect(response.status).toBe(200);
      return cleanedKeys();
    };

    it("본인이 올린 파일만 정리 대상으로 넘긴다", async () => {
      expect(await patchOwnImage(signedUrl(ownKey("aaaa-me.jpg")))).toEqual([
        ownKey("aaaa-me.jpg"),
      ]);
      expect(await patchOwnImage(signedUrl(KEYS.cover))).toEqual([]);
      expect(await patchOwnImage(signedUrl(KEYS.profile))).toEqual([]);
    });

    it("주소 하나에 키를 여러 개 넣어도 하나만 넘긴다", async () => {
      const packed = Array.from({ length: 50 }, (_, index) =>
        ownKey(`${index}`),
      ).join(",");

      expect(await patchOwnImage(`https://x.example/${packed}`)).toHaveLength(
        1,
      );
    });

    // 회원 행에 적힌 키는 "쓰는 중"으로 세므로, 남의 키를 적어 두면 관리자가 지운 파일이 남는다.
    it("남이 올린 파일 주소는 새로 넣을 수 없고, 이미 쓰던 것은 그대로 둘 수 있다", async () => {
      const member = {
        ...createUser({ id: IDs.member, role: "unverified" }),
        image: signedUrl(KEYS.profile),
        showcaseImageUrls: [],
      };
      const { app } = createCleanupApp("unverified", IDs.member, {
        getUserById: async () => member as never,
        updateUser: async () => member as never,
      });
      const patch = async (body: Record<string, unknown>) =>
        (
          await app.request(`/api/users/${IDs.member}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          })
        ).status;

      expect(await patch({ image: signedUrl(KEYS.cover) })).toBe(400);
      expect(await patch({ showcaseImageUrls: [signedUrl(KEYS.cover)] })).toBe(
        400,
      );
      expect(await patch({ personalLink: signedUrl(KEYS.cover) })).toBe(400);
      expect(await patch({ image: signedUrl(KEYS.profile) })).toBe(200);
      expect(await patch({ image: signedUrl(ownKey("aaaa-me.jpg")) })).toBe(
        200,
      );
      expect(await patch({ personalLink: "https://example.com/me" })).toBe(200);
    });

    // 수정 한 번마다 감사 기록 한 줄이 영구히 남고, 파일 정리는 참조 테이블을 모두 읽는다.
    it("본인 수정이 한도를 넘으면 저장하지 않고 429를 돌려준다", async () => {
      const limit = vi.fn(async () => ({ success: false }));
      const updateUser = vi.fn(async () => null);
      const { app } = createCleanupApp("unverified", IDs.member, {
        updateUser,
      });

      const response = await app.request(
        `/api/users/${IDs.member}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ personalLink: null }),
        },
        { PROFILE_UPLOAD_RATE_LIMITER: { limit } as never },
      );

      expect(response.status).toBe(429);
      expect(updateUser).not.toHaveBeenCalled();
      expect(limit).toHaveBeenCalledWith({
        key: `profile-update:${IDs.member}`,
      });
    });
  });

  it("정리가 실패해도 삭제 요청은 성공한다", async () => {
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({
        getActivityById: async () => activity() as never,
        listAttachments: async () => [],
        deleteActivity: async () => true,
      }),
      overrides: {
        deleteUnreferencedUploads: async () => {
          throw new Error("R2 unavailable");
        },
      },
    });

    const response = await app.request(`/api/activities/${ACTIVITY_ID}`, {
      method: "DELETE",
    });

    expect(response.status).toBe(204);
  });
  it("졸업스냅 포스터를 바꾸고 포트폴리오 사진을 빼면 그 파일만 정리 대상으로 넘긴다", async () => {
    const GRADUATION_SNAP_KEYS = {
      poster: "graduation-snap/user-1/image/aaaa-poster.png",
      newPoster: "graduation-snap/user-1/image/bbbb-poster.png",
      kept: "graduation-snap/user-1/image/cccc-kept.jpg",
      removed: "graduation-snap/user-1/image/dddd-removed.jpg",
    };
    const image = (key: string) => ({
      imageUrl: signedUrl(key),
      width: null,
      height: null,
    });
    const before = createGraduationSnap({
      posterImage: image(GRADUATION_SNAP_KEYS.poster),
      // 같은 파일을 대표 사진과 포트폴리오에 함께 쓸 수 있다.
      featureImage: image(GRADUATION_SNAP_KEYS.kept),
      portfolioImages: [
        image(GRADUATION_SNAP_KEYS.kept),
        image(GRADUATION_SNAP_KEYS.removed),
      ],
    });
    const after = createGraduationSnap({
      ...before,
      posterImage: image(GRADUATION_SNAP_KEYS.newPoster),
      portfolioImages: [image(GRADUATION_SNAP_KEYS.kept)],
    });
    const { app, cleanedKeys } = createCleanupApp("president", IDs.president, {
      updateGraduationSnap: async () => ({
        status: "saved" as const,
        content: after,
        previous: before,
        changedFields: ["posterImage", "portfolioImages"],
      }),
    });

    const response = await app.request("/api/graduation-snap", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedVersion: before.version,
        posterImage: after.posterImage,
        portfolioImages: after.portfolioImages,
      }),
    });

    expect(response.status).toBe(200);
    expect(cleanedKeys()).toEqual(
      [GRADUATION_SNAP_KEYS.poster, GRADUATION_SNAP_KEYS.removed].sort(),
    );
  });

  it("졸업스냅 문구만 바꾸면 정리를 건너뛴다", async () => {
    const content = createGraduationSnap({
      posterImage: {
        imageUrl: signedUrl("graduation-snap/user-1/image/aaaa-poster.png"),
        width: null,
        height: null,
      },
    });
    const { app, deleteUnreferencedUploads } = createCleanupApp(
      "president",
      IDs.president,
      {
        updateGraduationSnap: async () => ({
          status: "saved" as const,
          content: { ...content, title: "새 제목" },
          previous: content,
          changedFields: ["title"],
        }),
      },
    );

    const response = await app.request("/api/graduation-snap", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedVersion: content.version,
        title: "새 제목",
      }),
    });

    expect(response.status).toBe(200);
    expect(deleteUnreferencedUploads).not.toHaveBeenCalled();
  });

  it("옛 폼으로 저장하려다 버전 충돌이면 아무 파일도 정리하지 않는다", async () => {
    const { app, deleteUnreferencedUploads } = createCleanupApp(
      "president",
      IDs.president,
      {
        updateGraduationSnap: async () => ({ status: "conflict" as const }),
      },
    );

    const response = await app.request("/api/graduation-snap", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedVersion: 1,
        posterImage: {
          imageUrl: signedUrl("graduation-snap/user-1/image/aaaa-poster.png"),
        },
      }),
    });

    expect(response.status).toBe(409);
    expect(deleteUnreferencedUploads).not.toHaveBeenCalled();
  });
});
