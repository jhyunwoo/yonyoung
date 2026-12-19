import { createDb, type DbClient } from "../../platform/db/client";
import { createDbDataService } from "../../platform/db/data-service-composition";
import type { DataService } from "../services/types";

const drizzleClientCache = new WeakMap<D1Database, DbClient>();
const dataServiceCache = new WeakMap<D1Database, DataService>();

export const getDbClient = (database: D1Database): DbClient => {
  const cached = drizzleClientCache.get(database);
  if (cached) {
    return cached;
  }

  const db = createDb(database);
  drizzleClientCache.set(database, db);
  return db;
};

export const getDbDataService = (database: D1Database): DataService => {
  const cached = dataServiceCache.get(database);
  if (cached) {
    return cached;
  }

  const service = createDbDataService(database);
  dataServiceCache.set(database, service);
  return service;
};
