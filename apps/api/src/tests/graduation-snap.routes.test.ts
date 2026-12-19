import { describe, expect, it, vi } from "vitest";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import type {
  GraduationSnapEntity,
  GraduationSnapUpdate,
} from "../features/graduation-snap/graduation-snap.model";
import {
  IDs,
  createActor,
  createDataServiceMock,
  createGraduationSnap,
  createTestApp,
  expectErrorCode,
  fn,
  readJson,
} from "./test-helpers";
import { sanitizeRichTextHtml } from "../shared/content/rich-text";

const LEGACY_NOTICE_HTML =
  '<ul><li>안내</li></ul><a href="https://apply.example" data-validation-marker="present">신청</a>';

const updated = (
  content: GraduationSnapEntity,
  changedFields: (keyof GraduationSnapUpdate)[] = [],
  previous: GraduationSnapEntity = createGraduationSnap(),
) => ({ status: "saved" as const, content, previous, changedFields });

// 편집을 시작할 때 읽은 버전. 따로 적지 않은 요청은 모두 이 버전으로 보낸다.
const EXPECTED_VERSION = 3;

const patch = (
  app: ReturnType<typeof createTestApp>,
  body: Record<string, unknown>,
) =>
  app.request("/api/graduation-snap", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: EXPECTED_VERSION, ...body }),
  });

const createPresidentApp = (
  overrides: Parameters<typeof createDataServiceMock>[0] = {},
) =>
  createTestApp({
    actor: createActor("president", IDs.president),
    dataService: createDataServiceMock(overrides),
  });

describe("graduation snap routes", () => {
  it("미로그인 사용자는 졸업스냅 내용 조회 시 401을 반환한다", async () => {
    const getGraduationSnap = fn(async () => createGraduationSnap());
    const app = createTestApp({
      actor: null,
      dataService: createDataServiceMock({ getGraduationSnap }),
    });

    const response = await app.request("/api/graduation-snap");

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
    expect(getGraduationSnap).not.toHaveBeenCalled();
  });

  it("회장/부회장이 아니면 졸업스냅 내용을 조회·수정할 수 없다", async () => {
    const getGraduationSnap = fn(async () => createGraduationSnap());
    const updateGraduationSnap = fn(async () => updated(createGraduationSnap()));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({
        getGraduationSnap,
        updateGraduationSnap,
      }),
    });

    const readResponse = await app.request("/api/graduation-snap");
    const writeResponse = await patch(app, { title: "새 제목" });

    expect(readResponse.status).toBe(403);
    await expectErrorCode(readResponse, "FORBIDDEN");
    expect(writeResponse.status).toBe(403);
    await expectErrorCode(writeResponse, "FORBIDDEN");
    expect(getGraduationSnap).not.toHaveBeenCalled();
    expect(updateGraduationSnap).not.toHaveBeenCalled();
  });

  it("부회장은 저장 전 기본 내용을 조회할 수 있다", async () => {
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      dataService: createDataServiceMock({
        getGraduationSnap: async () => createGraduationSnap(),
      }),
    });

    const response = await app.request("/api/graduation-snap");

    expect(response.status).toBe(200);
    const body = await readJson<{ data: GraduationSnapEntity }>(response);
    expect(body.data).toEqual(DEFAULT_GRADUATION_SNAP);
  });

  it("조회 응답의 안내 본문은 리치텍스트 sanitizer를 거친다", async () => {
    const app = createPresidentApp({
      getGraduationSnap: async () =>
        createGraduationSnap({
          notices: [{ title: "안내", bodyHtml: LEGACY_NOTICE_HTML }],
        }),
    });

    const response = await app.request("/api/graduation-snap");

    const body = await readJson<{ data: GraduationSnapEntity }>(response);
    expect(body.data.notices[0]?.bodyHtml).toContain("<li>안내</li>");
    expect(body.data.notices[0]?.bodyHtml).toContain(
      'href="https://apply.example"',
    );
    expect(body.data.notices[0]?.bodyHtml).not.toContain(
      "data-validation-marker",
    );
  });

  it("회장은 바꾼 항목만 저장하고, 입력은 저장 형식으로 정리된다", async () => {
    const saved = createGraduationSnap({ title: "2027 졸업스냅 프로젝트" });
    const updateGraduationSnap = fn(async () =>
      updated(saved, ["title", "notices", "packages", "posterImage"]),
    );
    const app = createPresidentApp({ updateGraduationSnap });

    const response = await patch(app, {
      title: "  2027 졸업스냅 프로젝트  ",
      posterImage: { imageUrl: "https://cdn.example.com/poster.jpg" },
      packages: [
        {
          name: "1인 패키지",
          badge: "",
          price: "60,000원",
          details: [{ label: "촬영 시간", value: "약 60분" }],
        },
      ],
      notices: [
        {
          title: "유의 사항",
          bodyHtml:
            '<ul><li onclick="evil()"><strong>요금 납부</strong> 직접 납부</li></ul><script>alert(1)</script>',
        },
      ],
      portfolioImages: [
        { imageUrl: "https://cdn.example.com/1.jpg", width: 1448, height: 1920 },
        { imageUrl: "https://cdn.example.com/2.jpg", width: null },
      ],
    });

    expect(response.status).toBe(200);
    const body = await readJson<{ data: GraduationSnapEntity }>(response);
    expect(body.data.title).toBe("2027 졸업스냅 프로젝트");
    expect(updateGraduationSnap).toHaveBeenCalledWith({
      title: "2027 졸업스냅 프로젝트",
      posterImage: {
        imageUrl: "https://cdn.example.com/poster.jpg",
        width: null,
        height: null,
      },
      packages: [
        {
          name: "1인 패키지",
          badge: null,
          price: "60,000원",
          details: [{ label: "촬영 시간", value: "약 60분" }],
        },
      ],
      notices: [
        {
          title: "유의 사항",
          bodyHtml: "<ul><li><strong>요금 납부</strong> 직접 납부</li></ul>",
        },
      ],
      portfolioImages: [
        { imageUrl: "https://cdn.example.com/1.jpg", width: 1448, height: 1920 },
        { imageUrl: "https://cdn.example.com/2.jpg", width: null, height: null },
      ],
    }, EXPECTED_VERSION);
  });

  it("저장 트랜잭션이 알려 준 실제로 바뀐 항목만 감사 로그로 남긴다", async () => {
    const createAuditLog = fn(async () => undefined);
    const app = createPresidentApp({
      createAuditLog,
      updateGraduationSnap: async () =>
        updated(createGraduationSnap(), ["title", "applyEndDate"]),
    });

    const response = await patch(app, {
      title: "새 제목",
      applyStartDate: "2026-12-15",
      applyEndDate: "2027-02-10",
    });

    expect(response.status).toBe(200);
    expect(createAuditLog).toHaveBeenCalledTimes(1);
    expect(createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceType: "graduation_snap",
        resourceId: "default",
        action: "update",
        changedFields: ["applyEndDate", "title"],
      }),
    );
  });

  it("바뀐 값이 없으면 감사 로그를 남기지 않는다", async () => {
    const createAuditLog = fn(async () => undefined);
    const app = createPresidentApp({
      createAuditLog,
      updateGraduationSnap: async () => updated(createGraduationSnap(), []),
    });

    const response = await patch(app, { title: DEFAULT_GRADUATION_SNAP.title });

    expect(response.status).toBe(200);
    expect(createAuditLog).not.toHaveBeenCalled();
  });

  it.each([
    ["버전 말고 바꿀 항목이 없는 본문", {}],
    ["음수 버전", { title: "새 제목", expectedVersion: -1 }],
    ["모르는 항목", { unknownField: "x" }],
    ["빈 제목", { title: "   " }],
    ["너무 긴 제목", { title: "가".repeat(101) }],
    [
      "달력에 없는 날짜",
      { applyStartDate: "2027-02-01", applyEndDate: "2027-02-30" },
    ],
    [
      "자유 문구 날짜",
      { applyStartDate: "12월 15일", applyEndDate: "2027-02-07" },
    ],
    [
      "종료일이 시작일보다 빠름",
      { shootStartDate: "2027-02-14", shootEndDate: "2026-12-21" },
    ],
    ["시작일만 보냄", { applyStartDate: "2026-12-15" }],
    ["http(s)가 아닌 신청 링크", { applyUrl: "javascript:alert(1)" }],
    [
      "중복된 포트폴리오 사진",
      {
        portfolioImages: [
          { imageUrl: "https://cdn.example.com/a.jpg" },
          { imageUrl: "https://cdn.example.com/a.jpg" },
        ],
      },
    ],
    [
      "포트폴리오 사진 101장",
      {
        portfolioImages: Array.from({ length: 101 }, (_, index) => ({
          imageUrl: `https://cdn.example.com/${index}.jpg`,
        })),
      },
    ],
    [
      "패키지 7개",
      {
        packages: Array.from({ length: 7 }, () => ({
          name: "패키지",
          price: "1원",
          details: [],
        })),
      },
    ],
    [
      "sanitize 후 비는 안내 본문",
      { notices: [{ title: "안내", bodyHtml: "<script>alert(1)</script><p><br></p>" }] },
    ],
    [
      "너무 긴 안내 본문",
      { notices: [{ title: "안내", bodyHtml: `<p>${"가".repeat(10_000)}</p>` }] },
    ],
  ])("%s이면 400을 반환하고 저장하지 않는다", async (_label, body) => {
    const updateGraduationSnap = fn(async () => updated(createGraduationSnap()));
    const app = createPresidentApp({ updateGraduationSnap });

    const response = await patch(app, body);

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(updateGraduationSnap).not.toHaveBeenCalled();
  });

  it("안내 본문 길이는 sanitize한 결과로 잰다", async () => {
    const updateGraduationSnap = fn(async () => updated(createGraduationSnap()));
    const app = createPresidentApp({ updateGraduationSnap });
    // sanitizer가 rel을 고쳐 써서 길어지는 본문: 보낸 길이는 한도 안, 저장할 길이는 한도 밖
    const growing = '<a href="https://a.example" rel="x">x</a>'.repeat(240);
    // sanitizer가 속성을 지워 짧아지는 본문: 보낸 길이는 한도 밖, 저장할 길이는 한도 안
    const shrinking = `<p data-note="${"a".repeat(10_000)}">안내</p>`;
    expect(growing.length).toBeLessThanOrEqual(10_000);
    expect(sanitizeRichTextHtml(growing).length).toBeGreaterThan(10_000);
    expect(shrinking.length).toBeGreaterThan(10_000);

    const tooLongAfterSanitize = await patch(app, {
      notices: [{ title: "안내", bodyHtml: growing }],
    });
    const fineAfterSanitize = await patch(app, {
      notices: [{ title: "안내", bodyHtml: shrinking }],
    });
    const tooLongRaw = await patch(app, {
      notices: [{ title: "안내", bodyHtml: `<p>${"가".repeat(30_000)}</p>` }],
    });

    expect(tooLongAfterSanitize.status).toBe(400);
    await expectErrorCode(tooLongAfterSanitize, "BAD_REQUEST");
    expect(fineAfterSanitize.status).toBe(200);
    expect(tooLongRaw.status).toBe(400);
    expect(updateGraduationSnap).toHaveBeenCalledTimes(1);
    expect(updateGraduationSnap).toHaveBeenCalledWith(
      { notices: [{ title: "안내", bodyHtml: "<p>안내</p>" }] },
      EXPECTED_VERSION,
    );
  });

  it("저장된 안내 본문을 그대로 다시 보내도 통과한다", async () => {
    const updateGraduationSnap = fn(async () => updated(createGraduationSnap()));
    const app = createPresidentApp({ updateGraduationSnap });
    const stored = sanitizeRichTextHtml(
      '<a href="https://a.example" rel="x">x</a>'.repeat(100),
    );
    expect(stored.length).toBeLessThanOrEqual(10_000);

    const response = await patch(app, {
      notices: [{ title: "안내", bodyHtml: stored }],
    });

    expect(response.status).toBe(200);
    expect(updateGraduationSnap).toHaveBeenCalledWith(
      { notices: [{ title: "안내", bodyHtml: stored }] },
      EXPECTED_VERSION,
    );
  });

  it("편집을 시작할 때 읽은 버전(expectedVersion)이 없으면 400을 반환한다", async () => {
    const updateGraduationSnap = fn(async () => updated(createGraduationSnap()));
    const app = createPresidentApp({ updateGraduationSnap });

    const response = await app.request("/api/graduation-snap", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "새 제목" }),
    });

    expect(response.status).toBe(400);
    expect(updateGraduationSnap).not.toHaveBeenCalled();
  });

  it("그사이 다른 관리자가 저장했으면 409 VERSION_CONFLICT이고 파일 정리·감사 로그가 없다", async () => {
    const createAuditLog = fn(async () => undefined);
    const deleteUnreferencedUploads = vi.fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("president", IDs.president),
      dataService: createDataServiceMock({
        createAuditLog,
        updateGraduationSnap: async () => ({ status: "conflict" as const }),
      }),
      overrides: { deleteUnreferencedUploads },
    });

    const response = await patch(app, {
      posterImage: { imageUrl: "https://cdn.example.com/old-poster.jpg" },
    });

    expect(response.status).toBe(409);
    await expectErrorCode(response.clone(), "VERSION_CONFLICT");
    const body = await readJson<{ error: { message: string } }>(response);
    expect(body.error.message).toBe(
      "다른 관리자가 먼저 저장했습니다. 새로고침한 뒤 다시 저장해 주세요.",
    );
    expect(createAuditLog).not.toHaveBeenCalled();
    expect(deleteUnreferencedUploads).not.toHaveBeenCalled();
  });

  it("졸업스냅 감사 로그는 singleton id로만 조회할 수 있고 회장단만 볼 수 있다", async () => {
    const listAuditLogs = fn(async () => []);
    const presidentApp = createPresidentApp({ listAuditLogs });
    const managerApp = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({ listAuditLogs }),
    });

    const okResponse = await presidentApp.request(
      "/api/audit/graduation_snap/default",
    );
    const badIdResponse = await presidentApp.request(
      `/api/audit/graduation_snap/${IDs.otherUuid}`,
    );
    const managerResponse = await managerApp.request(
      "/api/audit/graduation_snap/default",
    );

    expect(okResponse.status).toBe(200);
    expect(badIdResponse.status).toBe(400);
    expect(managerResponse.status).toBe(403);
    expect(listAuditLogs).toHaveBeenCalledTimes(1);
    expect(listAuditLogs).toHaveBeenCalledWith("graduation_snap", "default", 20);
  });
});
