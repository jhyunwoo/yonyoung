import { drizzle } from "drizzle-orm/d1";
import type { Bindings } from "../../shared/env/bindings";
import { AppError } from "../../shared/errors/AppError";
import * as schema from "./schema";

export const resolveD1Database = (
  env: Pick<Bindings, "DB" | "db">,
): D1Database => {
  const database = env.DB ?? env.db;
  if (!database) {
    throw AppError.internal("D1 데이터베이스 바인딩이 구성되지 않았습니다.");
  }

  return database;
};

export const createDb = (database: D1Database) => {
  return drizzle(database, { schema });
};

export type DbClient = ReturnType<typeof createDb>;

export const createDbFromEnv = (env: Pick<Bindings, "DB" | "db">) => {
  return createDb(resolveD1Database(env));
};

const drizzleClientCache = new WeakMap<D1Database, DbClient>();

export const getDbClient = (database: D1Database): DbClient => {
  const cached = drizzleClientCache.get(database);
  if (cached) {
    return cached;
  }

  const db = createDb(database);
  drizzleClientCache.set(database, db);
  return db;
};
