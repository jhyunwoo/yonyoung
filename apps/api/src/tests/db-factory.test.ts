import { beforeEach, describe, expect, it, vi } from "vitest";

// getDbClient·getDbDataService는 각각 createDb·createDbDataService와 같은 모듈에 있어
// 모듈 mock으로는 내부 호출을 가로챌 수 없다. 둘 다 결국 drizzle()을 한 번 부르므로
// 생성 횟수는 drizzle 호출 횟수로 센다.
vi.mock("drizzle-orm/d1", () => ({
  drizzle: vi.fn((database: D1Database) => ({ database, kind: "client" })),
}));

import { drizzle } from "drizzle-orm/d1";
import { getDbClient } from "../platform/db/client";
import { getDbDataService } from "../app/data-service";

const createDatabase = (): D1Database => {
  return {} as D1Database;
};

describe("db factory cache", () => {
  const drizzleMock = vi.mocked(drizzle);

  beforeEach(() => {
    drizzleMock.mockClear();
  });

  it("같은 D1 인스턴스에 대해 drizzle client를 재사용한다", () => {
    const database = createDatabase();

    const first = getDbClient(database);
    const second = getDbClient(database);

    expect(first).toBe(second);
    expect(drizzleMock).toHaveBeenCalledTimes(1);
    expect(drizzleMock).toHaveBeenCalledWith(database, expect.anything());
  });

  it("다른 D1 인스턴스면 서로 다른 drizzle client를 생성한다", () => {
    const firstDatabase = createDatabase();
    const secondDatabase = createDatabase();

    const first = getDbClient(firstDatabase);
    const second = getDbClient(secondDatabase);

    expect(first).not.toBe(second);
    expect(drizzleMock).toHaveBeenCalledTimes(2);
  });

  it("같은 D1 인스턴스에 대해 data service를 재사용한다", () => {
    const database = createDatabase();

    const first = getDbDataService(database);
    const second = getDbDataService(database);

    expect(first).toBe(second);
    expect(drizzleMock).toHaveBeenCalledTimes(1);
    expect(drizzleMock).toHaveBeenCalledWith(database, expect.anything());
  });

  it("다른 D1 인스턴스면 서로 다른 data service를 생성한다", () => {
    const firstDatabase = createDatabase();
    const secondDatabase = createDatabase();

    const first = getDbDataService(firstDatabase);
    const second = getDbDataService(secondDatabase);

    expect(first).not.toBe(second);
    expect(drizzleMock).toHaveBeenCalledTimes(2);
  });
});
