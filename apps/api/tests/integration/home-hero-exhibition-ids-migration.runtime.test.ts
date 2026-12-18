import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const db = env.db as D1Database;
const migrations = env.TEST_MIGRATIONS as D1Migration[];

const MIGRATION = "0019_home_hero_exhibition_ids";
const EXHIBITION_ID = "40000000-0000-4000-8000-000000000001";
const ACTIVITY_ID = "20000000-0000-4000-8000-000000000001";

const insertSettings = (id: string, type: string, targetId: string | null) =>
  db
    .prepare(
      `INSERT INTO site_settings (id, footer_open_chat_url, footer_instagram_id, footer_email,
        footer_phone, footer_address, donate_bank_name, donate_account_number,
        donate_account_holder, home_hero_type, home_hero_target_id)
       VALUES (?, 'https://open.kakao.com/o/x', 'yonyoung', 'a@example.com', '010-0000-0000',
        '주소', '은행', '123', '연영회', ?, ?)`,
    )
    .bind(id, type, targetId)
    .run();

describe(`${MIGRATION} (실제 D1)`, () => {
  it("전시 하나를 고른 기존 설정을 전시 목록으로 옮기고, 다른 설정은 그대로 둔다", async () => {
    const index = migrations.findIndex((migration) => migration.name.startsWith(MIGRATION));
    expect(index).toBeGreaterThan(0);

    // 0018 까지 적용한 옛 스키마에 기존 데이터를 넣은 뒤 0019 를 적용한다.
    await applyD1Migrations(db, migrations.slice(0, index));
    await insertSettings("exhibition", "exhibition", EXHIBITION_ID);
    await insertSettings("exhibition-empty", "exhibition", null);
    await insertSettings("activity", "activity", ACTIVITY_ID);
    await insertSettings("latest", "latest_exhibition", null);
    await applyD1Migrations(db, migrations);

    const { results } = await db
      .prepare(
        "SELECT id, home_hero_type, home_hero_target_id, home_hero_exhibition_ids FROM site_settings ORDER BY id",
      )
      .all<{
        id: string;
        home_hero_type: string;
        home_hero_target_id: string | null;
        home_hero_exhibition_ids: string;
      }>();

    expect(results).toEqual([
      {
        id: "activity",
        home_hero_type: "activity",
        home_hero_target_id: ACTIVITY_ID,
        home_hero_exhibition_ids: "[]",
      },
      {
        id: "exhibition",
        home_hero_type: "exhibition",
        home_hero_target_id: null,
        home_hero_exhibition_ids: JSON.stringify([EXHIBITION_ID]),
      },
      {
        id: "exhibition-empty",
        home_hero_type: "exhibition",
        home_hero_target_id: null,
        home_hero_exhibition_ids: "[]",
      },
      {
        id: "latest",
        home_hero_type: "latest_exhibition",
        home_hero_target_id: null,
        home_hero_exhibition_ids: "[]",
      },
    ]);
  });
});
