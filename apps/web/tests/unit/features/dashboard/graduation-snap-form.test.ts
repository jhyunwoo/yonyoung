import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRADUATION_SNAP,
  GRADUATION_SNAP_LIMITS,
} from "@yonyoung/contracts/graduation-snap";
import {
  buildGraduationSnapTextInput,
  describeGraduationSnapField,
  moveListItem,
  toGraduationSnapDraft,
  toGraduationSnapImageInput,
  validateGraduationSnapTextInput,
  type GraduationSnapDraft,
} from "@/features/dashboard/graduation-snap/graduation-snap-form";

const draftOf = (patch: Partial<GraduationSnapDraft> = {}): GraduationSnapDraft => ({
  ...toGraduationSnapDraft(DEFAULT_GRADUATION_SNAP),
  ...patch,
});

describe("toGraduationSnapDraft", () => {
  it("서버 값을 그대로 옮기고 목록 항목마다 순서 기반 key 를 붙인다", () => {
    const draft = toGraduationSnapDraft(DEFAULT_GRADUATION_SNAP);

    expect(draft.title).toBe(DEFAULT_GRADUATION_SNAP.title);
    expect(draft.packages.map((item) => item.key)).toEqual(["package-0", "package-1"]);
    expect(draft.packages[0]?.details[1]?.key).toBe("package-0-detail-1");
    expect(draft.deliverySteps.map((step) => step.key)).toEqual([
      "step-0",
      "step-1",
      "step-2",
      "step-3",
    ]);
    expect(draft.notices[0]?.key).toBe("notice-0");
  });

  it("뱃지가 없는 패키지는 빈 칸으로 편집한다", () => {
    const draft = toGraduationSnapDraft(DEFAULT_GRADUATION_SNAP);
    expect(draft.packages[0]?.badge).toBe("");
    expect(draft.packages[1]?.badge).toBe("친구와 함께!");
  });
});

describe("buildGraduationSnapTextInput", () => {
  it("기본 내용은 key 만 빠지고 그대로 돌아가며, 읽은 버전을 expectedVersion 으로 보낸다", () => {
    const input = buildGraduationSnapTextInput(draftOf({ version: 3 }));
    const { posterImage, featureImage, portfolioImages, version, ...text } =
      DEFAULT_GRADUATION_SNAP;
    void posterImage;
    void featureImage;
    void portfolioImages;
    void version;

    expect(input).toEqual({ ...text, expectedVersion: 3 });
  });

  it("앞뒤 공백을 지우고 빈 뱃지는 null 로 보낸다", () => {
    const draft = draftOf();
    const input = buildGraduationSnapTextInput({
      ...draft,
      title: "  졸업스냅  ",
      packages: [
        {
          key: "p",
          name: " 단체 ",
          badge: "   ",
          price: " 1원 ",
          details: [{ key: "d", label: " 시간 ", value: " 1시간 " }],
        },
      ],
    });

    expect(input.title).toBe("졸업스냅");
    expect(input.packages).toEqual([
      {
        name: "단체",
        badge: null,
        price: "1원",
        details: [{ label: "시간", value: "1시간" }],
      },
    ]);
  });
});

describe("validateGraduationSnapTextInput", () => {
  it("기본 내용은 통과한다", () => {
    expect(validateGraduationSnapTextInput(buildGraduationSnapTextInput(draftOf()))).toBe(
      null,
    );
  });

  it("빈 필수 칸은 칸 이름으로 알려 준다", () => {
    const input = buildGraduationSnapTextInput(draftOf({ title: "   " }));
    expect(validateGraduationSnapTextInput(input)).toBe(
      "페이지 제목을(를) 입력해 주세요.",
    );
  });

  it("목록 안의 칸은 몇 번째 항목인지 함께 알려 준다", () => {
    const draft = draftOf();
    const packages = draft.packages.map((item, index) =>
      index === 1
        ? {
            ...item,
            details: item.details.map((detail, detailIndex) =>
              detailIndex === 0 ? { ...detail, label: "" } : detail,
            ),
          }
        : item,
    );
    const input = buildGraduationSnapTextInput({ ...draft, packages });

    expect(validateGraduationSnapTextInput(input)).toBe(
      "패키지 2 · 구성 항목 1 · 항목 이름을(를) 입력해 주세요.",
    );
  });

  it("http(s) 가 아닌 링크를 막는다", () => {
    const input = buildGraduationSnapTextInput(draftOf({ applyUrl: "forms.gle/abc" }));
    expect(validateGraduationSnapTextInput(input)).toBe(
      "신청 링크은(는) http:// 또는 https:// 로 시작하는 주소여야 합니다.",
    );
  });

  it("끝나는 날이 시작일보다 빠르면 계약의 기간 문장을 그대로 쓴다", () => {
    const input = buildGraduationSnapTextInput(
      draftOf({ applyStartDate: "2027-02-10", applyEndDate: "2027-02-01" }),
    );
    expect(validateGraduationSnapTextInput(input)).toMatch(/신청/);
  });

  it("비운 날짜는 어느 칸인지 알려 준다", () => {
    const input = buildGraduationSnapTextInput(draftOf({ shootEndDate: "" }));
    expect(validateGraduationSnapTextInput(input)).toBe("촬영 종료일을 입력해 주세요.");
  });

  it("저장 한도보다 긴 안내 본문은 사진을 올리기 전에 막는다", () => {
    const max = GRADUATION_SNAP_LIMITS.noticeBodyHtmlMaxLength;
    const draft = draftOf();
    const withBody = (bodyHtml: string) =>
      buildGraduationSnapTextInput({
        ...draft,
        notices: draft.notices.map((notice, index) =>
          index === 1 ? { ...notice, bodyHtml } : notice,
        ),
      });
    // "<p>" + 글자 + "</p>" 의 길이가 정확히 한도가 되게 만든다.
    const bodyOfLength = (length: number) => `<p>${"가".repeat(length - 7)}</p>`;

    expect(validateGraduationSnapTextInput(withBody(bodyOfLength(max)))).toBe(null);
    const message = `안내 카드 2 · 본문은(는) 서식을 포함해 최대 ${String(max)}자까지 저장할 수 있습니다. 내용을 줄여 주세요.`;
    expect(validateGraduationSnapTextInput(withBody(bodyOfLength(max + 1)))).toBe(
      message,
    );
    // 계약의 넉넉한 입력 상한보다 길어도 실제 저장 한도로 알려 준다.
    expect(
      validateGraduationSnapTextInput(
        withBody(bodyOfLength(GRADUATION_SNAP_LIMITS.noticeBodyHtmlInputMaxLength + 1)),
      ),
    ).toBe(message);
  });

  it("에디터의 빈 문서는 내용이 없는 안내 카드로 본다", () => {
    const draft = draftOf();
    const notices = [
      ...draft.notices,
      { key: "n", title: "새 안내", bodyHtml: "<p></p>" },
    ];
    const input = buildGraduationSnapTextInput({ ...draft, notices });

    expect(validateGraduationSnapTextInput(input)).toBe(
      `안내 카드 ${notices.length} · 본문을(를) 입력해 주세요.`,
    );
  });
});

describe("describeGraduationSnapField", () => {
  it("모르는 칸은 '입력값'으로 부른다", () => {
    expect(describeGraduationSnapField(["unknown"])).toBe("입력값");
  });
});

describe("toGraduationSnapImageInput", () => {
  it("크기를 모르면 null 로 채운다", () => {
    expect(toGraduationSnapImageInput({ imageUrl: "https://x/a.jpg" })).toEqual({
      imageUrl: "https://x/a.jpg",
      width: null,
      height: null,
    });
    expect(
      toGraduationSnapImageInput({ imageUrl: "https://x/a.jpg", width: 3, height: 4 }),
    ).toEqual({ imageUrl: "https://x/a.jpg", width: 3, height: 4 });
  });
});

describe("moveListItem", () => {
  it("항목을 한 칸 옮긴 새 배열을 돌려준다", () => {
    const items = ["a", "b", "c"];
    expect(moveListItem(items, 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveListItem(items, 2, -1)).toEqual(["a", "c", "b"]);
    expect(items).toEqual(["a", "b", "c"]);
  });

  it("범위를 벗어나면 그대로 둔다", () => {
    expect(moveListItem(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveListItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});
