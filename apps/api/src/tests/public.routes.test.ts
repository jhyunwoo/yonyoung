import { describe, expect, it, vi } from "vitest";
import { buildSignedPublicObjectUrl } from "../shared/storage/public-object-signature";
import {
  IDs,
  createActivity,
  createActivityImage,
  createDataServiceMock,
  createExhibition,
  createExhibitionImage,
  createGeneration,
  createGraduationSnap,
  createLinktree,
  createLinktreeItem,
  createRecruitingPlan,
  createSiteSettings,
  createTestApp,
  createUser,
  fn,
  readJson,
} from "./test-helpers";

const PUBLIC_MEDIA_SECRET =
  "test-public-media-signing-secret-at-least-32-chars";
const LEGACY_RECRUITING_RICH_TEXT =
  '<h2>공개 모집 안내</h2><p>정상 공개 본문</p><a href="https://apply.example" data-validation-marker="present">지원하기</a>';

const createImageBody = () =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.close();
    },
  });

const createR2BucketMock = (object: R2ObjectBody | null): R2Bucket =>
  ({
    get: vi.fn(async () => object),
    put: vi.fn(),
    head: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  }) as unknown as R2Bucket;

describe("public routes", () => {
  // 캐시는 URL 전체로 구분한다. 서명은 객체 키만 덮으므로, 다른 철자를 그대로 받으면 요청마다 R2를 읽는다.
  it("서명된 미디어 URL의 다른 철자는 R2를 읽지 않고 원래 주소로 보낸다", async () => {
    const publicUrl = await buildSignedPublicObjectUrl({
      baseUrl: "https://example.com",
      objectKey: "activities/user-member-0001/cover/example-image.jpeg",
      signingSecret: PUBLIC_MEDIA_SECRET,
    });
    const { pathname, search } = new URL(publicUrl);
    const bucket = createR2BucketMock(null as never);
    const app = createTestApp({ actor: null });
    const request = (url: string) =>
      app.request(url, {}, { BETTER_AUTH_SECRET: PUBLIC_MEDIA_SECRET, r2: bucket });

    for (const url of [
      `${publicUrl}&x=1`,
      `https://example.com${pathname}?x=1&${search.slice(1)}`,
      `https://example.com${pathname}${search}&${search.slice(1)}`,
      `https://example.com${pathname.replace("/cover/", "%2Fcover%2F")}${search}`,
    ]) {
      const response = await request(url);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`${pathname}${search}`);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(bucket.get).not.toHaveBeenCalled();
    expect((await request(`https://example.com${pathname}?x=1&sig=bad`)).status).toBe(404);
  });

  it("서명된 공개 미디어 URL로 이미지를 조회한다", async () => {
    const objectKey = "notices/user-member-0001/image/example-image.jpeg";
    const publicUrl = await buildSignedPublicObjectUrl({
      baseUrl: "https://example.com",
      objectKey,
      signingSecret: PUBLIC_MEDIA_SECRET,
    });
    const bucket = createR2BucketMock({
      body: createImageBody(),
      size: 3,
      httpEtag: '"etag-1"',
      httpMetadata: {
        contentType: "image/jpeg",
      },
    } as R2ObjectBody);
    const app = createTestApp({
      actor: null,
    });

    const response = await app.request(
      publicUrl,
      {},
      {
        BETTER_AUTH_SECRET: PUBLIC_MEDIA_SECRET,
        r2: bucket,
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("etag")).toBe('"etag-1"');
    expect(response.headers.get("cache-control")).toContain("max-age=300");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it("R2 메타데이터의 content-type이 비어 있어도 파일 확장자로 복구한다", async () => {
    const objectKey = "notices/user-member-0001/image/example-image.jpeg";
    const publicUrl = await buildSignedPublicObjectUrl({
      baseUrl: "https://example.com",
      objectKey,
      signingSecret: PUBLIC_MEDIA_SECRET,
    });
    const app = createTestApp({
      actor: null,
    });

    const response = await app.request(
      publicUrl,
      {},
      {
        BETTER_AUTH_SECRET: PUBLIC_MEDIA_SECRET,
        r2: createR2BucketMock({
          body: createImageBody(),
          size: 3,
          httpMetadata: {},
        } as R2ObjectBody),
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
  });

  it("전용 공개 URL 시크릿이 추가되어도 기존 BETTER_AUTH_SECRET 서명을 허용한다", async () => {
    const objectKey = "notices/user-member-0001/image/example-image.jpeg";
    const publicUrl = await buildSignedPublicObjectUrl({
      baseUrl: "https://example.com",
      objectKey,
      signingSecret: PUBLIC_MEDIA_SECRET,
    });
    const app = createTestApp({
      actor: null,
    });

    const response = await app.request(
      publicUrl,
      {},
      {
        BETTER_AUTH_SECRET: PUBLIC_MEDIA_SECRET,
        R2_PUBLIC_URL_SIGNING_SECRET:
          "new-dedicated-public-media-secret-at-least-32-chars",
        r2: createR2BucketMock({
          body: createImageBody(),
          size: 3,
          httpMetadata: {
            contentType: "image/jpeg",
          },
        } as R2ObjectBody),
      },
    );

    expect(response.status).toBe(200);
  });

  it("서명 시크릿 회전 중 이전 전용 시크릿으로 발급된 URL도 허용한다", async () => {
    const objectKey = "notices/user-member-0001/image/example-image.jpeg";
    const previousSecret =
      "previous-public-media-signing-secret-at-least-32-chars";
    const publicUrl = await buildSignedPublicObjectUrl({
      baseUrl: "https://example.com",
      objectKey,
      signingSecret: previousSecret,
    });
    const app = createTestApp({ actor: null });

    const response = await app.request(
      publicUrl,
      {},
      {
        R2_PUBLIC_URL_SIGNING_SECRET:
          "current-public-media-signing-secret-at-least-32-chars",
        R2_PUBLIC_URL_SIGNING_SECRET_PREVIOUS: previousSecret,
        r2: createR2BucketMock({
          body: createImageBody(),
          size: 3,
          httpMetadata: { contentType: "image/jpeg" },
        } as R2ObjectBody),
      },
    );

    expect(response.status).toBe(200);
  });

  it("비로그인 접근 시 공개 활동 목록을 조회한다", async () => {
    const listPublicActivities = fn(async () => [
      createActivity({
        id: "20000000-0000-4000-8000-000000000012",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        endDate: new Date("2026-01-05T00:00:00.000Z"),
      }),
      createActivity({
        id: "20000000-0000-4000-8000-000000000011",
        startDate: new Date("2025-01-01T00:00:00.000Z"),
        endDate: new Date("2025-01-05T00:00:00.000Z"),
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listPublicActivities }),
    });

    const response = await app.request("/api/public/activities");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: Array<{ id: string }> }>(response);
    expect(body.data.map((item) => item.id)).toEqual([
      "20000000-0000-4000-8000-000000000012",
      "20000000-0000-4000-8000-000000000011",
    ]);
    expect(listPublicActivities).toHaveBeenCalledTimes(1);
  });

  it("공개 활동 목록은 안전한 미디어 URL만 노출하고 unsafe 대표 이미지 항목을 제외한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listPublicActivities: async () => [
          createActivity({
            id: IDs.activity,
            description:
              '<p onclick="alert(1)">공개 활동</p><script>alert(2)</script>',
            detailImages: [
              createActivityImage({
                imageUrl: "https://safe.example/activity-detail.jpg",
              }),
              createActivityImage({
                id: IDs.otherUuid,
                imageUrl: "data:image/svg+xml,<svg onload=alert(1) />",
              }),
            ],
          }),
          createActivity({
            id: IDs.otherUuid,
            coverImageUrl: "javascript:alert(1)",
          }),
        ],
      }),
    });

    const response = await app.request("/api/public/activities");
    const body = await readJson<{
      data: Array<{
        id: string;
        description: string;
        detailImages: Array<{ imageUrl: string }>;
      }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.id).toBe(IDs.activity);
    expect(body.data[0]?.detailImages.map((image) => image.imageUrl)).toEqual([
      "https://safe.example/activity-detail.jpg",
    ]);
    expect(body.data[0]?.description).toContain("<p>공개 활동</p>");
    expect(body.data[0]?.description).not.toContain("<script");
    expect(body.data[0]?.description).not.toContain("onclick=");
  });

  it("공개 세부 이미지 응답은 원본 픽셀 크기를 노출하고 레거시 행은 null로 내려준다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listPublicActivities: async () => [
          createActivity({
            id: IDs.activity,
            detailImages: [
              createActivityImage({
                imageUrl: "https://safe.example/measured.jpg",
                width: 4000,
                height: 3000,
              }),
              createActivityImage({
                id: IDs.otherUuid,
                imageUrl: "https://safe.example/legacy.jpg",
              }),
            ],
          }),
        ],
      }),
    });

    const response = await app.request("/api/public/activities");
    const body = await readJson<{
      data: Array<{
        detailImages: Array<{
          width: number | null;
          height: number | null;
        }>;
      }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data[0]?.detailImages).toEqual([
      expect.objectContaining({ width: 4000, height: 3000 }),
      expect.objectContaining({ width: null, height: null }),
    ]);
  });

  it("비로그인 접근 시 공개 활동 상세를 조회한다", async () => {
    const getActivityById = fn(async () =>
      createActivity({ id: IDs.activity, title: "활동 상세" }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getActivityById }),
    });

    const response = await app.request(`/api/public/activities/${IDs.activity}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: { id: string; title: string } }>(response);
    expect(body.data.id).toBe(IDs.activity);
    expect(body.data.title).toBe("활동 상세");
    expect(getActivityById).toHaveBeenCalledWith(IDs.activity);
  });

  it("공개 활동 상세에는 마지막 수정 관리자 정보를 싣지 않는다", async () => {
    const getActivityById = fn(async () =>
      createActivity({
        id: IDs.activity,
        updatedBy: {
          id: IDs.president,
          name: "관리자",
          familyName: null,
          givenName: null,
          role: "president",
        },
      }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getActivityById }),
    });

    const response = await app.request(`/api/public/activities/${IDs.activity}`);
    const body = await readJson<{ data: { updatedBy: unknown } }>(response);

    expect(response.status).toBe(200);
    expect(body.data.updatedBy).toBeNull();
  });

  it("공개 링크트리와 기수 목록에도 마지막 수정 관리자 정보를 싣지 않는다", async () => {
    const editor = {
      id: IDs.president,
      name: "관리자",
      familyName: null,
      givenName: null,
      role: "president",
    };
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listLinktrees: fn(async () => [
          createLinktree({
            updatedBy: editor,
            items: [createLinktreeItem({ updatedBy: editor })],
          }),
        ]),
        listGenerations: fn(async () => [
          createGeneration({ updatedBy: editor }),
        ]),
      }),
    });

    const linktree = await readJson<{
      data: Array<{ updatedBy: unknown; items: Array<{ updatedBy: unknown }> }>;
    }>(await app.request("/api/public/linktree"));
    const generations = await readJson<{ data: Array<{ updatedBy: unknown }> }>(
      await app.request("/api/public/generations"),
    );

    expect(linktree.data).toHaveLength(1);
    expect(linktree.data[0]?.updatedBy).toBeNull();
    expect(linktree.data[0]?.items).toHaveLength(1);
    expect(linktree.data[0]?.items[0]?.updatedBy).toBeNull();
    expect(generations.data).toHaveLength(1);
    expect(generations.data[0]?.updatedBy).toBeNull();
  });

  it("공개 활동 상세는 unsafe 세부 이미지를 제외하고 unsafe 대표 이미지는 404로 숨긴다", async () => {
    const getActivityById = fn(async (id: string) =>
      id === IDs.activity
        ? createActivity({
            id,
            detailImages: [
              createActivityImage({
                imageUrl: "http://safe.example/activity-detail.jpg",
              }),
              createActivityImage({
                id: IDs.otherUuid,
                imageUrl: "vbscript:msgbox(1)",
              }),
            ],
          })
        : createActivity({
            id,
            coverImageUrl: "data:image/svg+xml,<svg onload=alert(1) />",
          }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getActivityById }),
    });

    const safeResponse = await app.request(
      `/api/public/activities/${IDs.activity}`,
    );
    const safeBody = await readJson<{
      data: { detailImages: Array<{ imageUrl: string }> };
    }>(safeResponse);
    const unsafeCoverResponse = await app.request(
      `/api/public/activities/${IDs.otherUuid}`,
    );

    expect(safeResponse.status).toBe(200);
    expect(safeBody.data.detailImages.map((image) => image.imageUrl)).toEqual([
      "http://safe.example/activity-detail.jpg",
    ]);
    expect(unsafeCoverResponse.status).toBe(404);
  });

  it("공개 활동 상세가 없으면 404를 반환한다", async () => {
    const getActivityById = fn(async () => null);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getActivityById }),
    });

    const response = await app.request(`/api/public/activities/${IDs.activity}`);
    expect(response.status).toBe(404);
  });

  it("비로그인 접근 시 공개 전시 목록을 조회한다", async () => {
    const listPublicExhibitions = fn(async () => [
      createExhibition({
        id: "40000000-0000-4000-8000-000000000012",
        startDate: new Date("2025-01-01T00:00:00.000Z"),
      }),
      createExhibition({
        id: "40000000-0000-4000-8000-000000000011",
        startDate: new Date("2024-01-01T00:00:00.000Z"),
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listPublicExhibitions }),
    });

    const response = await app.request("/api/public/exhibitions");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: Array<{ id: string }> }>(response);
    expect(body.data.map((item) => item.id)).toEqual([
      "40000000-0000-4000-8000-000000000012",
      "40000000-0000-4000-8000-000000000011",
    ]);
    expect(listPublicExhibitions).toHaveBeenCalledTimes(1);
  });

  it("공개 전시 목록은 안전한 미디어 URL만 노출하고 unsafe 대표 이미지 항목을 제외한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listPublicExhibitions: async () => [
          createExhibition({
            id: IDs.exhibition,
            description:
              '<h3>전시</h3><p onclick="alert(1)">공개 본문</p><script>alert(2)</script>',
            detailImages: [
              createExhibitionImage({
                imageUrl: "https://safe.example/exhibition-detail.jpg",
              }),
              createExhibitionImage({
                id: IDs.otherUuid,
                imageUrl: "javascript:alert(1)",
              }),
            ],
          }),
          createExhibition({
            id: IDs.otherUuid,
            coverImageUrl: "file:///etc/passwd",
          }),
        ],
      }),
    });

    const response = await app.request("/api/public/exhibitions");
    const body = await readJson<{
      data: Array<{
        id: string;
        description: string;
        detailImages: Array<{ imageUrl: string }>;
      }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.id).toBe(IDs.exhibition);
    expect(body.data[0]?.detailImages.map((image) => image.imageUrl)).toEqual([
      "https://safe.example/exhibition-detail.jpg",
    ]);
    expect(body.data[0]?.description).toContain("<p>공개 본문</p>");
    expect(body.data[0]?.description).not.toContain("<script");
    expect(body.data[0]?.description).not.toContain("onclick=");
  });

  it("공개 전시 응답의 설명 HTML은 sanitize 된다", async () => {
    const listPublicExhibitions = fn(async () => [
      createExhibition({
        description:
          '<h3>전시 안내</h3><script>alert("xss")</script><p onclick="evil()">본문</p>',
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listPublicExhibitions }),
    });

    const response = await app.request("/api/public/exhibitions");
    expect(response.status).toBe(200);

    const body = await readJson<{ data: Array<{ description: string }> }>(response);
    const description = body.data[0]?.description ?? "";
    expect(description).toContain("<h3>전시 안내</h3>");
    expect(description).toContain("<p>본문</p>");
    expect(description).not.toContain("<script");
    expect(description).not.toContain("onclick=");
  });

  it("비로그인 접근 시 공개 전시 상세를 조회한다", async () => {
    const getExhibitionById = fn(async () =>
      createExhibition({ id: IDs.exhibition, title: "전시 상세" }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getExhibitionById }),
    });

    const response = await app.request(`/api/public/exhibitions/${IDs.exhibition}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: { id: string; title: string } }>(response);
    expect(body.data.id).toBe(IDs.exhibition);
    expect(body.data.title).toBe("전시 상세");
    expect(getExhibitionById).toHaveBeenCalledWith(IDs.exhibition);
  });

  it("공개 전시 상세는 unsafe 세부 이미지를 제외하고 unsafe 대표 이미지는 404로 숨긴다", async () => {
    const getExhibitionById = fn(async (id: string) =>
      id === IDs.exhibition
        ? createExhibition({
            id,
            detailImages: [
              createExhibitionImage({
                imageUrl: "https://safe.example/exhibition-detail.jpg",
              }),
              createExhibitionImage({
                id: IDs.otherUuid,
                imageUrl: "data:image/svg+xml,<svg onload=alert(1) />",
              }),
            ],
          })
        : createExhibition({
            id,
            coverImageUrl: "javascript:alert(1)",
          }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getExhibitionById }),
    });

    const safeResponse = await app.request(
      `/api/public/exhibitions/${IDs.exhibition}`,
    );
    const safeBody = await readJson<{
      data: { detailImages: Array<{ imageUrl: string }> };
    }>(safeResponse);
    const unsafeCoverResponse = await app.request(
      `/api/public/exhibitions/${IDs.otherUuid}`,
    );

    expect(safeResponse.status).toBe(200);
    expect(safeBody.data.detailImages.map((image) => image.imageUrl)).toEqual([
      "https://safe.example/exhibition-detail.jpg",
    ]);
    expect(unsafeCoverResponse.status).toBe(404);
  });

  it("공개 전시 상세 응답도 설명 HTML을 sanitize 한다", async () => {
    const getExhibitionById = fn(async () =>
      createExhibition({
        id: IDs.exhibition,
        description:
          '<h2>타이틀</h2><p><a href="javascript:alert(1)">bad</a><a href="https://safe.example">safe</a></p>',
      }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getExhibitionById }),
    });

    const response = await app.request(`/api/public/exhibitions/${IDs.exhibition}`);
    expect(response.status).toBe(200);

    const body = await readJson<{ data: { description: string } }>(response);
    expect(body.data.description).toContain("<h2>타이틀</h2>");
    expect(body.data.description).toContain('href="https://safe.example"');
    expect(body.data.description).not.toContain("javascript:");
  });

  it("공개 전시 상세가 없으면 404를 반환한다", async () => {
    const getExhibitionById = fn(async () => null);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getExhibitionById }),
    });

    const response = await app.request(`/api/public/exhibitions/${IDs.exhibition}`);
    expect(response.status).toBe(404);
  });

  it("공개 링크트리는 비로그인 상태에서도 조회할 수 있다", async () => {
    const listLinktrees = fn(async () => [
      createLinktree({
        id: IDs.linktree,
        items: [
          createLinktreeItem({
            id: IDs.linktreeItem,
            linktreeId: IDs.linktree,
            name: "Instagram",
            link: "https://instagram.com/yonyoung",
          }),
        ],
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listLinktrees }),
    });

    const response = await app.request("/api/public/linktree");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: Array<{ id: string }> }>(response);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.id).toBe(IDs.linktree);
  });

  it("공개 링크트리에서 레거시 비-HTTP(S) 링크를 제외한다", async () => {
    const listLinktrees = fn(async () => [
      createLinktree({
        items: [
          createLinktreeItem({
            id: IDs.linktreeItem,
            link: "https://safe.example/profile",
          }),
          createLinktreeItem({
            id: IDs.otherUuid,
            link: "javascript:alert(1)",
          }),
        ],
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listLinktrees }),
    });

    const response = await app.request("/api/public/linktree");
    expect(response.status).toBe(200);

    const body = await readJson<{
      data: Array<{ items: Array<{ link: string }> }>;
    }>(response);
    expect(body.data[0]?.items.map((item) => item.link)).toEqual([
      "https://safe.example/profile",
    ]);
  });

  it("공개 사이트 기본 설정은 비로그인 상태에서도 조회할 수 있다", async () => {
    const getSiteSettings = fn(async () =>
      createSiteSettings({
        footerInstagramId: "yonyoung_archive",
      }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getSiteSettings }),
    });

    const response = await app.request("/api/public/site-settings");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: { footerInstagramId: string } }>(response);
    expect(body.data.footerInstagramId).toBe("yonyoung_archive");
    expect(getSiteSettings).toHaveBeenCalledTimes(1);
  });

  it("공개 사이트 설정의 레거시 비-HTTP(S) 링크는 안전한 기본값으로 대체한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getSiteSettings: async () =>
          createSiteSettings({ footerOpenChatUrl: "data:text/html,unsafe" }),
      }),
    });

    const response = await app.request("/api/public/site-settings");
    const body = await readJson<{ data: { footerOpenChatUrl: string } }>(response);

    expect(response.status).toBe(200);
    expect(body.data.footerOpenChatUrl).toBe(
      createSiteSettings().footerOpenChatUrl,
    );
  });

  it("공개 현재 연도 모집 계획은 비로그인 상태에서도 조회할 수 있다", async () => {
    const getCurrentRecruitingPlan = fn(async () =>
      createRecruitingPlan({
        year: 2031,
        title: "2031 모집",
      }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getCurrentRecruitingPlan }),
    });

    const response = await app.request("/api/public/recruiting-plan/current");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: { year: number; title: string } }>(response);
    expect(body.data.year).toBe(2031);
    expect(body.data.title).toBe("2031 모집");
    expect(getCurrentRecruitingPlan).toHaveBeenCalledTimes(1);
  });

  it("공개 모집 계획 응답에서 레거시 리치텍스트 속성을 제거한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getCurrentRecruitingPlan: async () =>
          createRecruitingPlan({ content: LEGACY_RECRUITING_RICH_TEXT }),
      }),
    });

    const response = await app.request("/api/public/recruiting-plan/current");
    const body = await readJson<{ data: { content: string } }>(response);

    expect(response.status).toBe(200);
    expect(body.data.content).toContain("<h2>공개 모집 안내</h2>");
    expect(body.data.content).toContain("<p>정상 공개 본문</p>");
    expect(body.data.content).toContain('href="https://apply.example"');
    expect(body.data.content).not.toContain("data-validation-marker");
  });

  it("공개 현재 연도 모집 계획이 없으면 null을 반환한다", async () => {
    const getCurrentRecruitingPlan = fn(async () => null);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getCurrentRecruitingPlan }),
    });

    const response = await app.request("/api/public/recruiting-plan/current");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: null }>(response);
    expect(body.data).toBeNull();
    expect(getCurrentRecruitingPlan).toHaveBeenCalledTimes(1);
  });

  it("공개 모집 계획에서 레거시 비-HTTP(S) 이미지 URL을 제외한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getCurrentRecruitingPlan: async () =>
          createRecruitingPlan({
            promotionImageUrls: [
              "https://safe.example/recruiting.jpg",
              "data:image/svg+xml,unsafe",
            ],
          }),
      }),
    });

    const response = await app.request("/api/public/recruiting-plan/current");
    const body = await readJson<{
      data: { promotionImageUrls: string[] };
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data.promotionImageUrls).toEqual([
      "https://safe.example/recruiting.jpg",
    ]);
  });

  it("공개 사이트 설정은 홈 히어로 종류와 대상을 함께 내보낸다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getSiteSettings: async () =>
          createSiteSettings({
            homeHeroType: "exhibition",
            homeHeroTargetId: null,
            homeHeroExhibitionIds: [IDs.exhibition, IDs.otherUuid],
          }),
      }),
    });

    const response = await app.request("/api/public/site-settings");
    const body = await readJson<{
      data: {
        homeHeroType: string;
        homeHeroTargetId: string | null;
        homeHeroExhibitionIds: string[];
      };
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data.homeHeroType).toBe("exhibition");
    expect(body.data.homeHeroTargetId).toBeNull();
    expect(body.data.homeHeroExhibitionIds).toEqual([
      IDs.exhibition,
      IDs.otherUuid,
    ]);
  });

  it("공개 사이트 설정은 직접 고른 홈 히어로 목록을 순서대로 내보낸다", async () => {
    const homeHeroItems = [
      { type: "graduation_snap" as const },
      { type: "activity" as const, id: IDs.activity },
      { type: "exhibition" as const, id: IDs.exhibition },
    ];
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getSiteSettings: async () =>
          createSiteSettings({
            homeHeroType: "custom",
            homeHeroTargetId: null,
            homeHeroItems,
          }),
      }),
    });

    const response = await app.request("/api/public/site-settings");
    const body = await readJson<{
      data: { homeHeroType: string; homeHeroItems: unknown[] };
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data.homeHeroType).toBe("custom");
    expect(body.data.homeHeroItems).toEqual(homeHeroItems);
  });

  it("공개 졸업스냅 내용은 비로그인 상태에서도 조회할 수 있다", async () => {
    const getGraduationSnap = fn(async () =>
      createGraduationSnap({ title: "2027 졸업스냅 프로젝트" }),
    );
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getGraduationSnap }),
    });

    const response = await app.request("/api/public/graduation-snap");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: { title: string; applyEndDate: string } }>(
      response,
    );
    expect(body.data.title).toBe("2027 졸업스냅 프로젝트");
    expect(body.data.applyEndDate).toBe("2027-02-07");
    expect(getGraduationSnap).toHaveBeenCalledTimes(1);
  });

  it("공개 졸업스냅 응답은 안내 본문을 sanitize하고 레거시 비-HTTP(S) 링크·사진을 걸러낸다", async () => {
    const safeImage = {
      imageUrl: "https://safe.example/portfolio.jpg",
      width: 1448,
      height: 1920,
    };
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        getGraduationSnap: async () =>
          createGraduationSnap({
            applyUrl: "javascript:alert(1)",
            posterImage: { imageUrl: "data:image/png;base64,AAAA", width: 1, height: 1 },
            featureImage: safeImage,
            notices: [
              { title: "안내", bodyHtml: LEGACY_RECRUITING_RICH_TEXT },
            ],
            portfolioImages: [
              safeImage,
              { imageUrl: "javascript:alert(1)", width: null, height: null },
            ],
          }),
      }),
    });

    const response = await app.request("/api/public/graduation-snap");
    const body = await readJson<{
      data: {
        applyUrl: string;
        posterImage: unknown;
        featureImage: unknown;
        notices: { bodyHtml: string }[];
        portfolioImages: unknown[];
      };
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data.applyUrl).toBe(createGraduationSnap().applyUrl);
    expect(body.data.posterImage).toBeNull();
    expect(body.data.featureImage).toEqual(safeImage);
    expect(body.data.notices[0]?.bodyHtml).toContain("<p>정상 공개 본문</p>");
    expect(body.data.notices[0]?.bodyHtml).not.toContain("data-validation-marker");
    expect(body.data.portfolioImages).toEqual([safeImage]);
  });

  it("공개 기수 목록은 sortOrder 기준 오름차순으로 정렬된다", async () => {
    const listGenerations = fn(async () => [
      createGeneration({
        id: IDs.generationAlt,
        sortOrder: 20,
      }),
      createGeneration({
        id: IDs.generation,
        sortOrder: 10,
      }),
    ]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listGenerations }),
    });

    const response = await app.request("/api/public/generations");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{ data: Array<{ id: string }> }>(response);
    expect(body.data.map((item) => item.id)).toEqual([
      IDs.generation,
      IDs.generationAlt,
    ]);
  });

  it("공개 사진가 목록은 최신 기수부터 정렬해 반환하며 민감 정보를 노출하지 않는다", async () => {
    const listGenerations = fn(async () => [
      createGeneration({
        id: IDs.generationAlt,
        name: "20기",
        sortOrder: 20,
      }),
      createGeneration({
        id: IDs.generation,
        name: "10기",
        sortOrder: 10,
      }),
    ]);
    const listUsers = fn(async () => [
      createUser({
        id: IDs.otherUser,
        name: "zeta",
        familyName: "최",
        givenName: "연",
        generationId: IDs.generation,
        email: "private-1@example.com",
      }),
      createUser({
        id: IDs.member,
        name: "alpha",
        familyName: "김",
        givenName: "민수",
        generationId: IDs.generation,
        showcaseImageUrls: [
          "https://example.com/showcase/member-1.jpg",
          "https://example.com/showcase/member-2.jpg",
        ],
        email: "private-2@example.com",
      }),
      createUser({
        id: IDs.manager,
        name: "beta",
        familyName: null,
        givenName: null,
        generationId: IDs.generationAlt,
        email: "private-3@example.com",
      }),
      createUser({
        id: IDs.vicePresident,
        name: "orphan",
        generationId: null,
      }),
    ]);

    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listGenerations, listUsers }),
    });

    const response = await app.request("/api/public/photographers");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=120");

    const body = await readJson<{
      data: Array<{
        id: string;
        members: Array<Record<string, unknown>>;
      }>;
    }>(response);

    expect(body.data.map((item) => item.id)).toEqual([
      IDs.generationAlt,
      IDs.generation,
    ]);
    expect(
      body.data[1]?.members.map((member) => member.id),
    ).toEqual([IDs.member, IDs.otherUser]);
    expect(body.data[0]?.members.map((member) => member.id)).toEqual([IDs.manager]);
    expect(body.data[1]?.members[0]?.showcaseImageUrls).toEqual([
      "https://example.com/showcase/member-1.jpg",
      "https://example.com/showcase/member-2.jpg",
    ]);
    expect(body.data[1]?.members[1]?.showcaseImageUrls).toEqual([]);
    expect(body.data[1]?.members[0]).not.toHaveProperty("email");
    expect(body.data[1]?.members[0]).not.toHaveProperty("phoneNumber");
    expect(body.data[1]?.members[0]).not.toHaveProperty("studentNumber");
    expect(listGenerations).toHaveBeenCalledTimes(1);
    expect(listUsers).toHaveBeenCalledTimes(1);
  });

  it("승인이 취소된 회원은 기수가 남아 있어도 공개 사진가 목록에 나오지 않는다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listGenerations: async () => [createGeneration()],
        listUsers: async () => [
          createUser({ id: IDs.member, generationId: IDs.generation }),
          createUser({
            id: IDs.otherUser,
            generationId: IDs.generation,
            role: "unverified",
          }),
        ],
      }),
    });

    const body = await readJson<{
      data: Array<{ members: Array<{ id: string }> }>;
    }>(await app.request("/api/public/photographers"));

    expect(body.data[0]?.members.map((member) => member.id)).toEqual([
      IDs.member,
    ]);
  });

  it("공개 사진가 응답에서 레거시 비-HTTP(S) 프로필 URL을 제거한다", async () => {
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({
        listGenerations: async () => [createGeneration()],
        listUsers: async () => [
          createUser({
            generationId: IDs.generation,
            image: "javascript:alert(1)",
            showcaseImageUrls: [
              "https://safe.example/showcase.jpg",
              "data:image/svg+xml,unsafe",
            ],
            personalLink: "javascript:alert(2)",
          }),
        ],
      }),
    });

    const response = await app.request("/api/public/photographers");
    const body = await readJson<{
      data: Array<{
        members: Array<{
          image: string | null;
          showcaseImageUrls: string[];
          personalLink: string | null;
        }>;
      }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.data[0]?.members[0]).toMatchObject({
      image: null,
      showcaseImageUrls: ["https://safe.example/showcase.jpg"],
      personalLink: null,
    });
  });

  it("공개 활동 목록은 cache hit 시 데이터 서비스를 재호출하지 않는다", async () => {
    const originalCaches = (globalThis as { caches?: unknown }).caches;
    const store = new Map<string, Response>();
    const match = fn(async (request: Request) => store.get(request.url)?.clone());
    const put = fn(async (request: Request, response: Response) => {
      store.set(request.url, response.clone());
    });
    (globalThis as { caches?: unknown }).caches = {
      default: { match, put },
    };

    try {
      const listPublicActivities = fn(async () => [createActivity()]);
      const app = createTestApp({
        actor: null,
        dataService: createDataServiceMock({ listPublicActivities }),
      });

      const firstResponse = await app.request("/api/public/activities");
      expect(firstResponse.status).toBe(200);
      expect(listPublicActivities).toHaveBeenCalledTimes(1);

      const secondResponse = await app.request("/api/public/activities");
      expect(secondResponse.status).toBe(200);
      expect(listPublicActivities).toHaveBeenCalledTimes(1);
      expect(match).toHaveBeenCalledTimes(2);
      expect(put).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as { caches?: unknown }).caches = originalCaches;
    }
  });
});

describe("public route path canonicalization", () => {
  it("같은 라우트를 퍼센트 인코딩한 다른 철자로 부르면 캐시 키를 늘리지 않고 404를 돌려준다", async () => {
    const listPublicActivities = fn(async () => [createActivity()]);
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ listPublicActivities }),
    });

    const encoded = await app.request("/api/public/activit%69es");
    const canonical = await app.request("/api/public/activities");

    expect(encoded.status).toBe(404);
    expect(canonical.status).toBe(200);
    expect(listPublicActivities).toHaveBeenCalledTimes(1);
  });

  // 공개 라우트는 서로 다른 라우터(attachments · public · page-views)에 나뉘어 마운트된다.
  // 정규형 검사는 앱 수준에서 모든 라우터보다 먼저 돈다. attachments 는 예전에 검사를 건너뛰던 라우터이고,
  // public · page-views 는 회귀 방지로 함께 확인한다.
  it.each([
    {
      router: "attachments",
      encodedPath: "/api/public/attachment%73?scope=site_donate",
      canonicalPath: "/api/public/attachments?scope=site_donate",
      init: undefined,
    },
    {
      router: "public",
      encodedPath: "/api/public/generation%73",
      canonicalPath: "/api/public/generations",
      init: undefined,
    },
    {
      router: "page-views",
      encodedPath: "/api/public/page-view%73",
      canonicalPath: "/api/public/page-views",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageType: "home" }),
      },
    },
  ])(
    "$router 라우터의 공개 경로도 퍼센트 인코딩 철자는 404, 정규형은 200이다",
    async ({ encodedPath, canonicalPath, init }) => {
      const listAttachments = fn(async () => []);
      const listGenerations = fn(async () => [createGeneration()]);
      const recordPageView = fn(async () => undefined);
      const app = createTestApp({
        actor: null,
        dataService: createDataServiceMock({
          listAttachments,
          listGenerations,
          recordPageView,
        }),
      });

      const encoded = await app.request(encodedPath, init);
      const canonical = await app.request(canonicalPath, init);

      expect(encoded.status).toBe(404);
      expect(canonical.status).toBe(200);
      expect(
        listAttachments.mock.calls.length +
          listGenerations.mock.calls.length +
          recordPageView.mock.calls.length,
      ).toBe(1);
    },
  );
});
