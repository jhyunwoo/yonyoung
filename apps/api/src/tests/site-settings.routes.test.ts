import { describe, expect, it } from "vitest";
import {
  IDs,
  createActivity,
  createActor,
  createDataServiceMock,
  createExhibition,
  createSiteSettings,
  createTestApp,
  expectErrorCode,
  fn,
  readJson,
} from "./test-helpers";

const updated = (
  settings: ReturnType<typeof createSiteSettings>,
  changedFields: (keyof ReturnType<typeof createSiteSettings>)[] = [],
) => ({ settings, changedFields });

describe("site settings routes", () => {
  it("미로그인 사용자는 사이트 설정 조회 시 401을 반환한다", async () => {
    const getSiteSettings = fn(async () => createSiteSettings());
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getSiteSettings }),
    });

    const response = await app.request("/api/site-settings");

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
    expect(getSiteSettings).not.toHaveBeenCalled();
  });

  it("회장/부회장이 아니면 사이트 설정 조회가 불가하다", async () => {
    const getSiteSettings = fn(async () => createSiteSettings());
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({ getSiteSettings }),
    });

    const response = await app.request("/api/site-settings");

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(getSiteSettings).not.toHaveBeenCalled();
  });

  it("회장은 사이트 설정을 조회할 수 있다", async () => {
    const getSiteSettings = fn(async () =>
      createSiteSettings({
        footerInstagramId: "yonyongpage",
      }),
    );
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({ getSiteSettings }),
    });

    const response = await app.request("/api/site-settings");

    expect(response.status).toBe(200);
    const body = await readJson<{ data: { footerInstagramId: string } }>(response);
    expect(body.data.footerInstagramId).toBe("yonyongpage");
    expect(getSiteSettings).toHaveBeenCalledTimes(1);
  });

  it("부회장은 사이트 설정을 조회할 수 있다", async () => {
    const getSiteSettings = fn(async () =>
      createSiteSettings({
        footerInstagramId: "vice-page",
      }),
    );
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      dataService: createDataServiceMock({ getSiteSettings }),
    });

    const response = await app.request("/api/site-settings");

    expect(response.status).toBe(200);
    const body = await readJson<{ data: { footerInstagramId: string } }>(response);
    expect(body.data.footerInstagramId).toBe("vice-page");
    expect(getSiteSettings).toHaveBeenCalledTimes(1);
  });

  it("회장/부회장이 아니면 사이트 설정 수정이 불가하다", async () => {
    const updateSiteSettings = fn(async () => updated(createSiteSettings()));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({ updateSiteSettings }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ footerPhone: "010-0000-0000" }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(updateSiteSettings).not.toHaveBeenCalled();
  });

  it("부회장은 사이트 설정을 수정할 수 있다", async () => {
    const updateSiteSettings = fn(async () =>
      updated(createSiteSettings({
        footerInstagramId: "vice_page",
        footerPhone: "010-9876-5432",
      })),
    );

    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      dataService: createDataServiceMock({
        updateSiteSettings,
      }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        footerInstagramId: "@vice_page",
        footerPhone: "010-9876-5432",
      }),
    });

    expect(response.status).toBe(200);
    const body = await readJson<{ data: { footerInstagramId: string; footerPhone: string } }>(
      response,
    );
    expect(body.data.footerInstagramId).toBe("vice_page");
    expect(body.data.footerPhone).toBe("010-9876-5432");
    expect(updateSiteSettings).toHaveBeenCalledWith({
      footerInstagramId: "vice_page",
      footerPhone: "010-9876-5432",
    });
  });

  it("사이트 설정 수정 본문이 비어있으면 400을 반환한다", async () => {
    const updateSiteSettings = fn(async () => updated(createSiteSettings()));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({ updateSiteSettings }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(updateSiteSettings).not.toHaveBeenCalled();
  });

  it("사이트 설정 수정 본문에 잘못된 url/email이 있으면 400을 반환한다", async () => {
    const updateSiteSettings = fn(async () => updated(createSiteSettings()));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({ updateSiteSettings }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        footerOpenChatUrl: "not-url",
        footerEmail: "not-email",
      }),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(updateSiteSettings).not.toHaveBeenCalled();
  });

  it("회장은 사이트 설정을 수정할 수 있고 인스타 아이디는 @가 제거된다", async () => {
    const updateSiteSettings = fn(async () =>
      updated(createSiteSettings({
        footerInstagramId: "yonyongpage",
        footerPhone: "010-1234-5678",
        donateBankName: "테스트은행",
      })),
    );

    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        updateSiteSettings,
      }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        footerInstagramId: "@yonyongpage",
        footerPhone: "010-1234-5678",
        donateBankName: "테스트은행",
      }),
    });

    expect(response.status).toBe(200);
    const body = await readJson<{
      data: { footerInstagramId: string; footerPhone: string; donateBankName: string };
    }>(response);
    expect(body.data.footerInstagramId).toBe("yonyongpage");
    expect(body.data.footerPhone).toBe("010-1234-5678");
    expect(body.data.donateBankName).toBe("테스트은행");
    expect(updateSiteSettings).toHaveBeenCalledWith({
      footerInstagramId: "yonyongpage",
      footerPhone: "010-1234-5678",
      donateBankName: "테스트은행",
    });
  });

  it("저장 트랜잭션이 알려 준 실제로 바뀐 항목만 감사 로그로 남긴다", async () => {
    const updateSiteSettings = fn(async () =>
      updated(createSiteSettings({ donateBankName: "테스트은행" }), ["donateBankName"]),
    );
    const createAuditLog = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({ updateSiteSettings, createAuditLog }),
    });

    // 웹 폼처럼 바뀌지 않은 항목(예금주)도 함께 보낸다.
    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ donateBankName: "테스트은행", donateAccountHolder: "연영회" }),
    });

    expect(response.status).toBe(200);
    expect(createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceType: "site_settings",
        resourceId: "default",
        action: "update",
        actorId: IDs.president,
        changedFields: ["donateBankName"],
      }),
    );
  });

  it("바뀐 값이 없으면 감사 로그를 남기지 않는다", async () => {
    const createAuditLog = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        updateSiteSettings: fn(async () => updated(createSiteSettings(), [])),
        createAuditLog,
      }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ donateBankName: "같은은행" }),
    });

    expect(response.status).toBe(200);
    expect(createAuditLog).not.toHaveBeenCalled();
  });

  // 직접 고르기 목록에 섞어 넣는 전시·활동(위 전시 목록·활동 하나와 다른 id)
  const MIXED_EXHIBITION_ID = "40000000-0000-4000-8000-000000000009";
  const MIXED_ACTIVITY_ID = "20000000-0000-4000-8000-000000000009";

  it("홈 히어로로 있는 전시·활동을 고르면 저장한다", async () => {
    const getExhibitionById = fn(async () => createExhibition());
    const getActivityById = fn(async () => createActivity());
    const updateSiteSettings = fn(async () => ({
      settings: createSiteSettings(),
      changedFields: [],
    }));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        getExhibitionById,
        getActivityById,
        updateSiteSettings,
      }),
    });

    for (const [body, saved] of [
      [
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [IDs.otherUuid, IDs.exhibition],
        },
        {
          homeHeroType: "exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [IDs.otherUuid, IDs.exhibition],
          homeHeroItems: [],
        },
      ],
      // 전시가 아닌 종류는 전시 목록을 보내지 않아도 빈 목록으로 저장한다.
      [
        { homeHeroType: "activity", homeHeroTargetId: IDs.activity },
        {
          homeHeroType: "activity",
          homeHeroTargetId: IDs.activity,
          homeHeroExhibitionIds: [],
          homeHeroItems: [],
        },
      ],
      [
        { homeHeroType: "graduation_snap", homeHeroTargetId: null },
        {
          homeHeroType: "graduation_snap",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
          homeHeroItems: [],
        },
      ],
      [
        {
          homeHeroType: "latest_exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
        },
        {
          homeHeroType: "latest_exhibition",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
          homeHeroItems: [],
        },
      ],
      // 직접 고르기는 섞인 목록을 순서대로 저장하고, 전시 목록은 비운다.
      [
        {
          homeHeroType: "custom",
          homeHeroTargetId: null,
          homeHeroItems: [
            { type: "activity", id: MIXED_ACTIVITY_ID },
            { type: "graduation_snap" },
            { type: "exhibition", id: MIXED_EXHIBITION_ID },
          ],
        },
        {
          homeHeroType: "custom",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
          homeHeroItems: [
            { type: "activity", id: MIXED_ACTIVITY_ID },
            { type: "graduation_snap" },
            { type: "exhibition", id: MIXED_EXHIBITION_ID },
          ],
        },
      ],
    ] as const) {
      const response = await app.request("/api/site-settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(200);
      expect(updateSiteSettings).toHaveBeenLastCalledWith(saved);
    }
    expect(getExhibitionById).toHaveBeenCalledWith(IDs.otherUuid);
    expect(getExhibitionById).toHaveBeenCalledWith(IDs.exhibition);
    expect(getActivityById).toHaveBeenCalledWith(IDs.activity);
    expect(getExhibitionById).toHaveBeenCalledWith(MIXED_EXHIBITION_ID);
    expect(getActivityById).toHaveBeenCalledWith(MIXED_ACTIVITY_ID);
  });

  it("홈 히어로로 고른 전시·활동이 없으면 400을 반환하고 저장하지 않는다", async () => {
    const updateSiteSettings = fn(async () => ({
      settings: createSiteSettings(),
      changedFields: [],
    }));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        // 목록 가운데 하나만 없어도 거절한다.
        getExhibitionById: async (id: string) =>
          id === IDs.exhibition ? createExhibition() : null,
        getActivityById: async () => null,
        updateSiteSettings,
      }),
    });

    for (const body of [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [IDs.exhibition, IDs.otherUuid],
      },
      { homeHeroType: "activity", homeHeroTargetId: IDs.otherUuid },
      // 직접 고르기 목록의 전시·활동도 같은 규칙으로 확인한다.
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "graduation_snap" },
          { type: "exhibition", id: IDs.exhibition },
          { type: "exhibition", id: IDs.otherUuid },
        ],
      },
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "exhibition", id: IDs.exhibition },
          { type: "activity", id: IDs.otherUuid },
        ],
      },
    ]) {
      const response = await app.request("/api/site-settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
      await expectErrorCode(response, "BAD_REQUEST");
    }
    expect(updateSiteSettings).not.toHaveBeenCalled();
  });

  const exhibitionIds = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    );

  it("홈 히어로 전시는 10개까지 고를 수 있다", async () => {
    const updateSiteSettings = fn(async () => ({
      settings: createSiteSettings(),
      changedFields: [],
    }));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        getExhibitionById: async () => createExhibition(),
        updateSiteSettings,
      }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: exhibitionIds(10),
      }),
    });

    expect(response.status).toBe(200);
    expect(updateSiteSettings).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["대상 없는 전시", { homeHeroType: "exhibition", homeHeroTargetId: null }],
    [
      "빈 전시 목록",
      { homeHeroType: "exhibition", homeHeroTargetId: null, homeHeroExhibitionIds: [] },
    ],
    [
      "11개 전시 목록",
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: exhibitionIds(11),
      },
    ],
    [
      "같은 전시가 두 번 든 목록",
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [IDs.exhibition, IDs.exhibition],
      },
    ],
    [
      "uuid가 아닌 전시",
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: ["exhibition-1"],
      },
    ],
    ["예전처럼 대상 하나로 보낸 전시", { homeHeroType: "exhibition", homeHeroTargetId: IDs.exhibition }],
    [
      "전시 목록이 붙은 활동",
      {
        homeHeroType: "activity",
        homeHeroTargetId: IDs.activity,
        homeHeroExhibitionIds: [IDs.exhibition],
      },
    ],
    ["종류 없이 보낸 전시 목록", { homeHeroExhibitionIds: [IDs.exhibition] }],
    ["빈 직접 고르기 목록", { homeHeroType: "custom", homeHeroTargetId: null, homeHeroItems: [] }],
    ["목록 없는 직접 고르기", { homeHeroType: "custom", homeHeroTargetId: null }],
    [
      "11개 직접 고르기 목록",
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: exhibitionIds(11).map((id) => ({ type: "exhibition", id })),
      },
    ],
    [
      "졸업스냅이 두 번 든 직접 고르기 목록",
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "graduation_snap" }, { type: "graduation_snap" }],
      },
    ],
    [
      "같은 활동이 두 번 든 직접 고르기 목록",
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "activity", id: IDs.activity },
          { type: "activity", id: IDs.activity },
        ],
      },
    ],
    [
      "모르는 종류의 항목",
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "notice", id: IDs.exhibition }],
      },
    ],
    [
      "uuid가 아닌 항목",
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "activity", id: "activity-1" }],
      },
    ],
    [
      "직접 고르기 목록이 붙은 전시",
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [IDs.exhibition],
        homeHeroItems: [{ type: "graduation_snap" }],
      },
    ],
    ["종류 없이 보낸 직접 고르기 목록", { homeHeroItems: [{ type: "graduation_snap" }] }],
    ["대상이 붙은 졸업스냅", { homeHeroType: "graduation_snap", homeHeroTargetId: IDs.otherUuid }],
    ["종류만 보냄", { homeHeroType: "latest_exhibition" }],
    ["대상만 보냄", { homeHeroTargetId: IDs.otherUuid }],
    ["모르는 종류", { homeHeroType: "notice", homeHeroTargetId: null }],
    ["uuid가 아닌 대상", { homeHeroType: "activity", homeHeroTargetId: "activity-1" }],
  ])("홈 히어로 입력이 %s이면 400을 반환한다", async (_label, body) => {
    const updateSiteSettings = fn(async () => ({
      settings: createSiteSettings(),
      changedFields: [],
    }));
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        getExhibitionById: async () => createExhibition(),
        updateSiteSettings,
      }),
    });

    const response = await app.request("/api/site-settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(updateSiteSettings).not.toHaveBeenCalled();
  });

  it("사이트 설정 감사 로그는 singleton id로만 조회할 수 있다", async () => {
    const listAuditLogs = fn(async () => []);
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({ listAuditLogs }),
    });

    const okResponse = await app.request("/api/audit/site_settings/default");
    const badResponse = await app.request("/api/audit/site_settings/other");

    expect(okResponse.status).toBe(200);
    expect(listAuditLogs).toHaveBeenCalledWith("site_settings", "default", 20);
    expect(badResponse.status).toBe(400);
  });
});
