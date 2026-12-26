import { describe, expect, it } from "vitest";
import {
  IDs,
  createActivity,
  createActivityImage,
  createActor,
  createAttachment,
  createDataServiceMock,
  createExhibition,
  createExhibitionImage,
  createLinktree,
  createLinktreeItem,
  createTestApp,
  fn,
} from "./test-helpers";

const TOKEN = "3f6c8a2e-5b1d-4c7e-9a4f-2d8e6b1c0a71-photo.jpg";
const mediaUrl = (key: string) =>
  `https://yonyoung.example/api/public/media/${key}?sig=abc`;

const FOREIGN = `users/${IDs.member}/profile/${TOKEN}`;
const OWN = `activities/${IDs.manager}/detail/${TOKEN}`;
// 다른 운영진이 올려 이미 이 항목에 걸려 있는 사진
const EXISTING = `activities/${IDs.president}/cover/${TOKEN}`;

const EXAMPLES = {
  "남의 파일 주소": mediaUrl(FOREIGN),
  "외부 주소의 쿼리에 적은 남의 키": `https://example.com/?k=${encodeURIComponent(FOREIGN)}`,
  "내 키에 겹쳐 적은 남의 키": `https://example.com/users/${IDs.manager}/profile/${FOREIGN}`,
};

const activity = createActivity({ coverImageUrl: mediaUrl(EXISTING) });
const exhibition = createExhibition({ coverImageUrl: mediaUrl(EXISTING) });
const linktree = createLinktree({
  items: [createLinktreeItem({ link: mediaUrl(EXISTING) })],
});

const createApp = () => {
  const writes = {
    createActivity: fn(async () => activity),
    updateActivity: fn(async () => activity),
    addActivityImage: fn(async () => createActivityImage()),
    addActivityImages: fn(async () => [createActivityImage()]),
    updateActivityImage: fn(async () => createActivityImage()),
    updateActivityImages: fn(async () => [createActivityImage()]),
    createExhibition: fn(async () => exhibition),
    updateExhibition: fn(async () => exhibition),
    addExhibitionImage: fn(async () => createExhibitionImage()),
    addExhibitionImages: fn(async () => [createExhibitionImage()]),
    updateExhibitionImage: fn(async () => createExhibitionImage()),
    updateExhibitionImages: fn(async () => [createExhibitionImage()]),
    addLinktreeItem: fn(async () => createLinktreeItem()),
    updateLinktreeItem: fn(async () => createLinktreeItem()),
    addAttachment: fn(async () => createAttachment()),
  };
  const app = createTestApp({
    actor: createActor("manager", IDs.manager),
    dataService: createDataServiceMock({
      ...writes,
      getActivityById: async () => activity,
      getExhibitionById: async () => exhibition,
      getLinktreeById: async () => linktree,
      listLinktrees: async () => [linktree],
    }),
  });
  const writeCount = () =>
    Object.values(writes).reduce((sum, write) => sum + write.mock.calls.length, 0);
  const send = async (method: string, path: string, body: unknown) =>
    (
      await app.request(path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).status;
  return { send, writeCount };
};

type Case = [
  label: string,
  method: string,
  path: string,
  body: (url: string) => unknown,
];

const range = { startDate: 1, endDate: 2, generationId: IDs.generation };
const describedIn = (url: string) => `<p><a href="${url}">자료</a></p>`;

const mediaCases = (
  label: string,
  base: string,
  id: string,
  imageId: string,
  create: Record<string, unknown>,
): Case[] => [
  [`${label} 생성 커버`, "POST", base, (url) => ({ ...create, coverImageUrl: url })],
  [
    `${label} 생성 본문`,
    "POST",
    base,
    (url) => ({
      ...create,
      coverImageUrl: "https://example.com/a.jpg",
      description: describedIn(url),
    }),
  ],
  [`${label} 수정 커버`, "PATCH", `${base}/${id}`, (url) => ({ coverImageUrl: url })],
  [
    `${label} 수정 본문`,
    "PATCH",
    `${base}/${id}`,
    (url) => ({ description: describedIn(url) }),
  ],
  [`${label} 사진 추가`, "POST", `${base}/${id}/images`, (url) => ({ imageUrl: url })],
  [
    `${label} 사진 일괄 추가`,
    "POST",
    `${base}/${id}/images/batch`,
    (url) => [{ imageUrl: "https://example.com/a.jpg" }, { imageUrl: url }],
  ],
  [
    `${label} 사진 수정`,
    "PATCH",
    `${base}/${id}/images/${imageId}`,
    (url) => ({ imageUrl: url }),
  ],
  [
    `${label} 사진 일괄 수정`,
    "PATCH",
    `${base}/${id}/images/batch`,
    (url) => [{ imageId, imageUrl: url }],
  ],
];

const updateCases: Case[] = [
  ...mediaCases("활동", "/api/activities", IDs.activity, IDs.activityImage, {
    title: "출사",
    description: "<p>본문</p>",
    ...range,
  }),
  ...mediaCases("전시", "/api/exhibitions", IDs.exhibition, IDs.exhibitionImage, {
    title: "전시",
    place: "갤러리",
    description: "<p>본문</p>",
    ...range,
  }),
  [
    "링크 수정",
    "PATCH",
    `/api/linktree/${IDs.linktree}/items/${IDs.linktreeItem}`,
    (url) => ({ link: url }),
  ],
];
const createCases: Case[] = [
  [
    "링크 추가",
    "POST",
    `/api/linktree/${IDs.linktree}/items`,
    (url) => ({ name: "자료", link: url }),
  ],
  [
    "첨부 링크",
    "POST",
    "/api/attachments",
    (url) => ({
      scope: "activity",
      resourceId: IDs.activity,
      title: "자료",
      linkUrl: url,
    }),
  ],
];

// 살아 있는 행에 적힌 키는 쓰는 중인 파일로 세므로, 남의 키를 적어 두면 지운 파일이 계속 공개된다.
describe("남이 올린 파일의 주소", () => {
  it.each([...updateCases, ...createCases])(
    "%s에 새로 넣을 수 없다",
    async (_label, method, path, body) => {
      const { send, writeCount } = createApp();
      for (const [example, url] of Object.entries(EXAMPLES)) {
        expect(await send(method, path, body(url)), example).toBe(400);
      }
      expect(writeCount()).toBe(0);
    },
  );

  it.each([...updateCases, ...createCases])(
    "%s에 본인이 올린 파일과 외부 주소는 넣을 수 있다",
    async (_label, method, path, body) => {
      const { send } = createApp();
      expect(await send(method, path, body(mediaUrl(OWN)))).toBeLessThan(300);
      expect(
        await send(method, path, body("https://example.com/exhibitions/2026/detail/a")),
      ).toBeLessThan(300);
    },
  );

  it.each(updateCases.filter(([label]) => !label.includes("생성")))(
    "%s에서 이미 걸려 있던 다른 운영진의 파일은 그대로 둘 수 있다",
    async (_label, method, path, body) => {
      const { send } = createApp();
      expect(await send(method, path, body(mediaUrl(EXISTING)))).toBeLessThan(300);
    },
  );
});
