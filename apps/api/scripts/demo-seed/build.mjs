import { createHmac } from "node:crypto";
import { buildAnalytics } from "./analytics.mjs";
import {
  ACTIVITIES,
  ATTACHMENTS,
  CONTENT_AS_OF,
  EXHIBITIONS,
  EXTRA_GENERATIONS,
  GENERATIONS,
  GRADUATION_SNAP,
  HOME_HERO,
  LINKTREES,
  MEMBERS,
  OFFICERS,
  PDF_DOCUMENTS,
  PENDING_MEMBERS,
  RECRUITING_PLAN,
  SHOWCASE_THEMES,
  SITE_SETTINGS,
} from "./content.mjs";
import { buildPdf } from "./pdf.mjs";
import photos from "./photos.json" with { type: "json" };
import { createRandom, userIdFrom, uuidFrom } from "./random.mjs";
import { buildInserts } from "./sql.mjs";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** 서버가 받는 서명 비밀 값의 최소 길이(public-object-signature.ts) */
export const SIGNING_SECRET_MIN_LENGTH = 32;

/** 비우는 순서. 외래 키를 가진 표가 먼저다. user 는 트리거 때문에 따로 다룬다. */
const TABLES_BEFORE_USER = [
  "analytics_pending_engagement",
  "analytics_events",
  "page_view_entries",
  "page_views",
  "view_counts",
  "audit_logs",
  "multipart_uploads",
  "upload_reservations",
  "linktree_items",
  "linktree",
  "recruiting_plans",
  "site_settings",
  "graduation_snap_content",
  "attachments",
  "activity_images",
  "activities",
  "exhibition_images",
  "exhibitions",
  "oauth_access_token",
  "oauth_refresh_token",
  "oauth_consent",
  "oauth_client_resource",
  "oauth_client_assertion",
  "oauth_client",
  "oauth_resource",
  "jwks",
  "verification",
  "account",
  "session",
  "user_generations",
];
const TABLES_AFTER_USER = ["generations"];
export const CLEARED_TABLES = [
  ...TABLES_BEFORE_USER,
  "user",
  ...TABLES_AFTER_USER,
];

const PLACEHOLDER_ID = "demo-seed-placeholder";

/**
 * 마지막 회장을 지우면 트리거(user_preserve_last_active_president_hard_delete)가 막는다. 트리거를
 * 건드리지 않고 비우려고 임시 회장 한 명을 먼저 넣고, 새 회원을 넣은 뒤 지운다.
 */
const buildClearStatements = () => [
  ...TABLES_BEFORE_USER.map((table) => `DELETE FROM \`${table}\`;`),
  `INSERT OR IGNORE INTO \`user\` (\`id\`, \`name\`, \`email\`, \`role\`) VALUES ('${PLACEHOLDER_ID}', '임시', '${PLACEHOLDER_ID}@example.com', 'president');`,
  `DELETE FROM \`user\` WHERE \`id\` <> '${PLACEHOLDER_ID}';`,
  ...TABLES_AFTER_USER.map((table) => `DELETE FROM \`${table}\`;`),
];

const photoById = new Map(photos.map((photo) => [photo.id, photo]));

/** 원본 비율 그대로가 아닌 두 가지 쓰임새. 전시 표지는 포스터처럼 세로로 자른다. */
const CROPS = {
  poster: { width: 1000, height: 1500 },
  avatar: { width: 400, height: 400 },
};

/** 한국 날짜의 0시. 관리 화면의 날짜 입력도 이 값으로 저장한다. */
const kstDate = (date) => Date.parse(`${date}T00:00:00+09:00`);

/**
 * 데모 DB 를 통째로 바꾸는 SQL 문장과 R2 에 올릴 파일 목록을 만든다. 파일·네트워크·시계를 읽지
 * 않으므로 같은 입력이면 같은 결과가 나온다.
 */
export const buildDemoSeed = ({ now, siteOrigin, signingSecret }) => {
  if (now < kstDate(CONTENT_AS_OF)) {
    throw new Error(`기준 시각은 ${CONTENT_AS_OF} 이후여야 한다.`);
  }
  if (signingSecret.length < SIGNING_SECRET_MIN_LENGTH) {
    throw new Error(
      `서명 비밀 값은 ${SIGNING_SECRET_MIN_LENGTH}자 이상이어야 한다.`,
    );
  }

  const files = [];
  const auditLogs = [];

  // public-object-signature.ts 의 signObjectKey·buildSignedPublicObjectUrl 과 같은 방식이다.
  // 여기서 만드는 키에는 URL 인코딩이 필요한 글자가 없다.
  const registerFile = ({ resource, actorId, slot, name, ...source }) => {
    const key = `${resource}/${actorId}/${slot}/${uuidFrom(`file:${files.length}`)}-${name}`;
    const signature = createHmac("sha256", signingSecret)
      .update(key)
      .digest("base64url");
    files.push({ key, ...source });
    return `${siteOrigin}/api/public/media/${key}?sig=${signature}`;
  };
  const addPhoto = ({ resource, actorId, slot, photoId, crop }) => {
    const photo = photoById.get(photoId);
    if (!photo) {
      throw new Error(`photos.json 에 없는 사진: ${photoId}`);
    }
    const { width, height } = crop ? CROPS[crop] : photo;
    const url = registerFile({
      resource,
      actorId,
      slot,
      name: `photo-${photoId}.jpg`,
      contentType: "image/jpeg",
      photo: { id: photoId, width, height },
    });
    return { url, width, height };
  };

  const audit = (resourceType, resourceId, action, actor, fields, at) => {
    auditLogs.push({
      id: uuidFrom(`audit:${auditLogs.length}`),
      resource_type: resourceType,
      resource_id: resourceId,
      action,
      actor_id: actor.id,
      actor_name: actor.name,
      actor_role: actor.role,
      changed_fields: JSON.stringify([...fields].sort()),
      created_at: at,
    });
  };

  // ── 기수 ────────────────────────────────────────────────────────────────
  const generationYear = (generation) => 1965 + generation;
  const generationIds = new Map(
    GENERATIONS.map((generation) => [
      generation,
      uuidFrom(`generation:${generation}`),
    ]),
  );
  const generationRows = GENERATIONS.map((generation) => {
    const year = generationYear(generation);
    const createdAt = kstDate(`${year}-02-20`) + 14 * HOUR;
    return {
      id: generationIds.get(generation),
      name: `${generation}기`,
      sort_order: generation,
      start_date: kstDate(`${year}-03-01`),
      // 2월 마지막 날
      end_date: kstDate(`${year + 1}-03-01`) - DAY,
      created_at: createdAt,
      updated_at: createdAt,
      deleted_at: null,
    };
  });

  // ── 회원 ────────────────────────────────────────────────────────────────
  const members = GENERATIONS.flatMap((generation) =>
    MEMBERS[generation].map(
      ([slug, familyName, givenName, college, department, role]) => ({
        slug,
        id: userIdFrom(slug),
        name: `${familyName}${givenName}`,
        familyName,
        givenName,
        college,
        department,
        role,
        generation,
      }),
    ),
  );
  const memberBySlug = new Map(members.map((member) => [member.slug, member]));
  /** 그해 임원. 역할은 지금이 아니라 그때의 역할이다. */
  const officersOf = (generation) =>
    OFFICERS[generation].map((slug, index) => {
      const { id, name } = memberBySlug.get(slug);
      return {
        id,
        name,
        role: ["president", "vice_president"][index] ?? "manager",
      };
    });
  const currentGeneration = GENERATIONS.at(-1);
  const [president, vicePresident] = officersOf(currentGeneration);

  for (const [index, generation] of GENERATIONS.entries()) {
    audit(
      "generation",
      generationRows[index].id,
      "create",
      officersOf(generation)[0],
      ["endDate", "name", "sortOrder", "startDate"],
      generationRows[index].created_at,
    );
  }

  const memberRandom = createRandom("members");
  const avatarPhotoIds = memberRandom.shuffle(photos.map((photo) => photo.id));
  const studentNumber = (year, index) =>
    `${year}000${String(index + 1).padStart(3, "0")}`;
  const phoneNumber = (index) =>
    `010-0000-${String(1001 + index * 7).padStart(4, "0")}`;

  const memberRows = members.map((member, index) => {
    const year = generationYear(member.generation);
    const createdAt =
      kstDate(`${year}-03-15`) +
      memberRandom.int(0, 5) * DAY +
      memberRandom.int(10 * 60, 22 * 60) * 60_000;
    const [approver] = officersOf(member.generation);
    let updatedAt = createdAt + memberRandom.int(2, 30) * HOUR;
    audit("user", member.id, "update", approver, ["role"], updatedAt);
    // 이듬해 봄에 정회원이 된다.
    if (member.generation < currentGeneration) {
      updatedAt =
        kstDate(`${year + 1}-03-05`) + memberRandom.int(18, 22) * HOUR + index;
      const [nextPresident] = officersOf(member.generation + 1);
      audit("user", member.id, "update", nextPresident, ["role"], updatedAt);
    }

    const image = memberRandom.chance(0.88)
      ? addPhoto({
          resource: "users",
          actorId: member.id,
          slot: "profile",
          photoId: avatarPhotoIds[index],
          crop: "avatar",
        }).url
      : null;
    // 세 명에 한 명꼴로 대표 사진을 올렸다.
    const theme =
      index % 3 === 0
        ? SHOWCASE_THEMES[(index / 3) % SHOWCASE_THEMES.length]
        : [];
    const showcase = theme.map(
      (photoId) =>
        addPhoto({
          resource: "users",
          actorId: member.id,
          slot: "profile",
          photoId,
        }).url,
    );
    if (showcase.length > 0) {
      updatedAt += memberRandom.int(1, 40) * DAY;
      audit(
        "user",
        member.id,
        "update",
        member,
        ["collaborationAvailable", "personalLink", "showcaseImageUrls"],
        updatedAt,
      );
    }

    const generations = [
      ...(EXTRA_GENERATIONS[member.slug] ?? []),
      member.generation,
    ];
    return {
      id: member.id,
      name: member.name,
      email: `${member.slug}@example.com`,
      email_verified: 1,
      image,
      showcase_image_urls: JSON.stringify(showcase),
      created_at: createdAt,
      updated_at: updatedAt,
      family_name: member.familyName,
      given_name: member.givenName,
      college: member.college,
      department: member.department,
      student_number: studentNumber(year - memberRandom.int(0, 3), index),
      phone_number: phoneNumber(index),
      collaboration_available:
        showcase.length > 0 || memberRandom.chance(0.3) ? 1 : 0,
      personal_link:
        showcase.length > 0
          ? `https://example.com/photos/${member.slug.replace(".", "-")}`
          : null,
      role: member.role,
      generation_id: generationIds.get(generations[0]),
      latest_generation_sort_order: generations[0],
      deleted_at: null,
    };
  });

  const pendingRows = PENDING_MEMBERS.map(
    ([slug, familyName, givenName, college, department], index) => {
      const createdAt =
        now - (index * 2 + 1) * DAY - memberRandom.int(1, 20) * HOUR;
      const hasProfile = familyName !== null;
      const order = members.length + index;
      return {
        id: userIdFrom(slug),
        name: hasProfile ? `${familyName}${givenName}` : "새 회원",
        email: `${slug}@example.com`,
        email_verified: 1,
        image: null,
        showcase_image_urls: "[]",
        created_at: createdAt,
        updated_at: hasProfile ? createdAt + 4 * 60_000 : createdAt,
        family_name: familyName,
        given_name: givenName,
        college: college ?? null,
        department: department ?? null,
        student_number: hasProfile ? studentNumber(2026, order) : null,
        phone_number: hasProfile ? phoneNumber(order) : null,
        collaboration_available: 0,
        personal_link: null,
        role: "unverified",
        generation_id: null,
        latest_generation_sort_order: null,
        deleted_at: null,
      };
    },
  );

  const userGenerationRows = members.flatMap((member, index) =>
    [member.generation, ...(EXTRA_GENERATIONS[member.slug] ?? [])].map(
      (generation) => ({
        user_id: member.id,
        generation_id: generationIds.get(generation),
        created_at: memberRows[index].created_at,
      }),
    ),
  );

  // ── 활동·전시 ─────────────────────────────────────────────────────────────
  const contentRandom = createRandom("contents");
  /** 활동과 전시는 표 이름과 몇 열만 다르다. */
  const buildContents = ({ type, resource, parentColumn, items, extra }) => {
    const rows = [];
    const imageRows = [];
    for (const item of items) {
      const id = uuidFrom(`${type}:${item.key}`);
      const [startDate, endDate] = item.dates.map(kstDate);
      const officers = officersOf(item.generation);
      const author = officers[contentRandom.int(0, officers.length - 1)];
      // 활동은 끝난 며칠 뒤에, 전시는 열기 열흘쯤 전에 올린다.
      const createdAt =
        (type === "activity"
          ? endDate + contentRandom.int(1, 4) * DAY
          : startDate - contentRandom.int(8, 14) * DAY) +
        contentRandom.int(19 * 60, 23 * 60) * 60_000;
      const cover = addPhoto({
        resource,
        actorId: author.id,
        slot: "cover",
        photoId: item.cover,
        crop: type === "exhibition" ? "poster" : undefined,
      });
      audit(
        type,
        id,
        "create",
        author,
        [
          "coverImageUrl",
          "description",
          "endDate",
          "generationId",
          "startDate",
          "title",
          ...Object.keys(extra?.audit ?? {}),
        ],
        createdAt,
      );

      let updatedAt = createdAt + contentRandom.int(2, 9) * 60_000;
      item.photos.forEach((photoId, index) => {
        const image = addPhoto({
          resource,
          actorId: author.id,
          slot: "detail",
          photoId,
        });
        imageRows.push({
          id: uuidFrom(`${type}-image:${item.key}:${index}`),
          [parentColumn]: id,
          image_url: image.url,
          sort_order: index,
          width: image.width,
          height: image.height,
          created_at: updatedAt,
          updated_at: updatedAt,
          deleted_at: null,
        });
      });
      audit(type, id, "update", author, ["detailImages"], updatedAt);

      // 올린 뒤 며칠 안에 글이나 표지를 조금 고친다.
      for (const fields of [
        ["description"],
        ["coverImageUrl"],
        ["description", "title"],
      ].slice(0, contentRandom.int(0, 3))) {
        updatedAt += contentRandom.int(1, 30) * HOUR;
        const editor = officers[contentRandom.int(0, officers.length - 1)];
        audit(type, id, "update", editor, fields, updatedAt);
      }

      rows.push({
        id,
        title: item.title,
        description: item.body,
        start_date: startDate,
        end_date: endDate,
        cover_image_url: cover.url,
        generation_id: generationIds.get(item.generation),
        ...extra?.columns(item),
        created_at: createdAt,
        updated_at: updatedAt,
        deleted_at: null,
      });
    }
    return { rows, imageRows };
  };

  const activities = buildContents({
    type: "activity",
    resource: "activities",
    parentColumn: "activity_id",
    items: ACTIVITIES,
  });
  const exhibitions = buildContents({
    type: "exhibition",
    resource: "exhibitions",
    parentColumn: "exhibition_id",
    items: EXHIBITIONS,
    extra: {
      audit: { place: true, placeAddress: true },
      columns: (item) => ({
        place: item.place,
        place_address: item.placeAddress,
      }),
    },
  });

  // ── 첨부 ────────────────────────────────────────────────────────────────
  const activityRowByKey = new Map(
    ACTIVITIES.map((item, index) => [item.key, activities.rows[index]]),
  );
  const attachmentOrder = new Map();
  const attachmentRows = ATTACHMENTS.map((item, index) => {
    const activity = item.activity ? activityRowByKey.get(item.activity) : null;
    const id = uuidFrom(`attachment:${index}`);
    const scope = activity ? "activity" : "site_donate";
    const resourceId = activity?.id ?? null;
    const sortOrder = attachmentOrder.get(resourceId) ?? 0;
    attachmentOrder.set(resourceId, sortOrder + 1);
    const createdAt =
      (activity?.created_at ?? kstDate("2026-11-30") + 20 * HOUR) +
      (sortOrder + 1) * 5 * 60_000;
    const document = item.file ? buildPdf(PDF_DOCUMENTS[item.file]) : null;
    const file = document && {
      url: registerFile({
        resource: activity ? "activities" : "site",
        actorId: president.id,
        slot: "file",
        name: `${item.file}.pdf`,
        contentType: "application/pdf",
        body: document,
      }),
      size: document.length,
    };
    audit(
      "attachment",
      id,
      "create",
      president,
      file
        ? ["fileName", "fileSize", "fileUrl", "mimeType", "scope", "title"]
        : ["linkUrl", "scope", "title"],
      Math.max(createdAt, kstDate("2026-03-01")),
    );
    return {
      id,
      scope,
      resource_id: resourceId,
      title: item.title,
      file_url: file?.url ?? null,
      file_name: item.fileName ?? null,
      file_size: file?.size ?? null,
      mime_type: file ? "application/pdf" : null,
      link_url: item.linkUrl ?? null,
      sort_order: sortOrder,
      created_at: createdAt,
      updated_at: createdAt,
      deleted_at: null,
    };
  });

  // ── 링크트리 ─────────────────────────────────────────────────────────────
  const linktreeCreatedAt = kstDate("2026-03-02") + 15 * HOUR;
  const linktreeRows = LINKTREES.map((group, index) => ({
    id: uuidFrom(`linktree:${index}`),
    name: group.name,
    created_at: linktreeCreatedAt + index * HOUR,
    updated_at: linktreeCreatedAt + index * HOUR,
    deleted_at: null,
  }));
  const linktreeItemRows = LINKTREES.flatMap((group, groupIndex) =>
    group.items.map(([name, link], index) => {
      const createdAt =
        linktreeRows[groupIndex].created_at + (index + 1) * 60_000;
      return {
        id: uuidFrom(`linktree-item:${groupIndex}:${index}`),
        linktree_id: linktreeRows[groupIndex].id,
        name,
        link,
        created_at: createdAt,
        updated_at: createdAt,
        deleted_at: null,
      };
    }),
  );
  for (const row of linktreeRows) {
    audit(
      "linktree",
      row.id,
      "create",
      vicePresident,
      ["name"],
      row.created_at,
    );
  }
  for (const row of linktreeItemRows) {
    audit(
      "linktree_item",
      row.id,
      "create",
      vicePresident,
      ["link", "name"],
      row.created_at,
    );
  }

  // ── 모집 계획·졸업스냅·사이트 설정 ─────────────────────────────────────────
  const recruitingAt = kstDate("2026-12-18") + 21 * HOUR;
  const recruitingRow = {
    year: RECRUITING_PLAN.year,
    title: RECRUITING_PLAN.title,
    content: RECRUITING_PLAN.content,
    promotion_image_urls: JSON.stringify(
      RECRUITING_PLAN.photos.map(
        (photoId) =>
          addPhoto({
            resource: "notices",
            actorId: president.id,
            slot: "image",
            photoId,
          }).url,
      ),
    ),
    recruitment_start_at: Date.parse(RECRUITING_PLAN.recruitmentStart),
    recruitment_end_at: Date.parse(RECRUITING_PLAN.recruitmentEnd),
    created_at: recruitingAt,
    updated_at: recruitingAt,
  };

  /** 행이 하나뿐인 설정이 저장될 때마다 남은 기록. 첫 저장부터 마지막 저장까지의 시각을 돌려준다. */
  const auditSaves = (resourceType, saves) => {
    const times = saves.map(([date, hour, actor, fields]) => {
      const at = kstDate(date) + hour * HOUR;
      audit(resourceType, "default", "update", actor, fields, at);
      return at;
    });
    return {
      createdAt: times[0],
      updatedAt: times.at(-1),
      count: times.length,
    };
  };

  const snapImage = (photoId, crop) => {
    const image = addPhoto({
      resource: "graduation-snap",
      actorId: vicePresident.id,
      slot: "image",
      photoId,
      crop,
    });
    return { imageUrl: image.url, width: image.width, height: image.height };
  };
  const snapSaves = auditSaves("graduation_snap", [
    ["2026-12-10", 20, vicePresident, ["title", "intro", "packages"]],
    ["2026-12-10", 21, vicePresident, ["deliverySteps", "notices"]],
    ["2026-12-11", 22, vicePresident, ["posterImage", "featureImage"]],
    ["2026-12-12", 14, vicePresident, ["portfolioImages"]],
    ["2026-12-13", 19, president, ["credit", "applyStartDate", "applyEndDate"]],
    ["2026-12-19", 16, president, ["portfolioImages"]],
  ]);
  const snap = GRADUATION_SNAP;
  const snapRow = {
    id: "default",
    title: snap.title,
    intro: snap.intro,
    apply_start_date: snap.applyStartDate,
    apply_end_date: snap.applyEndDate,
    shoot_start_date: snap.shootStartDate,
    shoot_end_date: snap.shootEndDate,
    apply_url: snap.applyUrl,
    apply_button_label: snap.applyButtonLabel,
    contact_url: snap.contactUrl,
    poster_image: JSON.stringify(snapImage(snap.poster, "poster")),
    feature_image: JSON.stringify(snapImage(snap.feature)),
    credit: snap.credit,
    packages: JSON.stringify(snap.packages),
    delivery_steps: JSON.stringify(snap.deliverySteps),
    delivery_note_title: snap.deliveryNoteTitle,
    delivery_note_body: snap.deliveryNoteBody,
    notice_title: snap.noticeTitle,
    notices: JSON.stringify(snap.notices),
    closing_title: snap.closingTitle,
    closing_text: snap.closingText,
    portfolio_description: snap.portfolioDescription,
    portfolio_closing_title: snap.portfolioClosingTitle,
    portfolio_images: JSON.stringify(
      snap.portfolioPhotos.map((photoId) => snapImage(photoId)),
    ),
    version: snapSaves.count,
    created_at: snapSaves.createdAt,
    updated_at: snapSaves.updatedAt,
  };

  const settingsSaves = auditSaves("site_settings", [
    ["2026-03-03", 13, president, ["footerEmail", "footerPhone"]],
    ["2026-03-03", 14, president, ["footerOpenChatUrl", "footerInstagramId"]],
    [
      "2026-06-20",
      17,
      vicePresident,
      ["donateAccountHolder", "donateBankName"],
    ],
    ["2026-11-09", 21, president, ["homeHeroItems", "homeHeroType"]],
    ["2026-12-14", 20, vicePresident, ["homeHeroItems"]],
  ]);
  const heroItems = HOME_HERO.map(({ type, key }) =>
    key ? { type, id: uuidFrom(`${type}:${key}`) } : { type },
  );
  const settingsRow = {
    id: "default",
    footer_open_chat_url: SITE_SETTINGS.footerOpenChatUrl,
    footer_instagram_id: SITE_SETTINGS.footerInstagramId,
    footer_email: SITE_SETTINGS.footerEmail,
    footer_phone: SITE_SETTINGS.footerPhone,
    footer_address: SITE_SETTINGS.footerAddress,
    donate_bank_name: SITE_SETTINGS.donateBankName,
    donate_account_number: SITE_SETTINGS.donateAccountNumber,
    donate_account_holder: SITE_SETTINGS.donateAccountHolder,
    home_hero_type: "custom",
    home_hero_target_id: null,
    home_hero_exhibition_ids: "[]",
    home_hero_items: JSON.stringify(heroItems),
    created_at: settingsSaves.createdAt,
    updated_at: settingsSaves.updatedAt,
  };

  // ── 방문 통계 ─────────────────────────────────────────────────────────────
  const analytics = buildAnalytics({
    now,
    contents: [
      ...activities.rows.map((row) => ({ type: "activity", ...row })),
      ...exhibitions.rows.map((row) => ({ type: "exhibition", ...row })),
    ].map((row) => ({
      type: row.type,
      id: row.id,
      createdAt: row.created_at,
      startDate: row.start_date,
      endDate: row.end_date,
    })),
  });

  // 부모 → 자식 순서
  const tables = [
    ["generations", generationRows],
    ["user", [...memberRows, ...pendingRows]],
    ["user_generations", userGenerationRows],
    ["activities", activities.rows],
    ["activity_images", activities.imageRows],
    ["exhibitions", exhibitions.rows],
    ["exhibition_images", exhibitions.imageRows],
    ["attachments", attachmentRows],
    ["linktree", linktreeRows],
    ["linktree_items", linktreeItemRows],
    ["recruiting_plans", [recruitingRow]],
    ["site_settings", [settingsRow]],
    ["graduation_snap_content", [snapRow]],
    ["audit_logs", auditLogs.sort((a, b) => a.created_at - b.created_at)],
    ...Object.entries(analytics),
  ];

  return {
    statements: [
      ...buildClearStatements(),
      ...tables.flatMap(([table, rows]) => buildInserts(table, rows)),
      `DELETE FROM \`user\` WHERE \`id\` = '${PLACEHOLDER_ID}';`,
    ],
    files,
    rowCounts: Object.fromEntries(
      tables.map(([table, rows]) => [table, rows.length]),
    ),
  };
};
