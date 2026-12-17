import 'server-only';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { readEnv } from '@/lib/env';
import * as schema from './schema';

type Db = ReturnType<typeof createDb>;

/**
 * The mirror handle.
 *
 * Single-writer, local, single-user — so one connection for the process is the whole story.
 * Held on globalThis because Next re-evaluates modules on HMR and we do not want a new SQLite
 * handle (and a new WAL reader) on every edit.
 */
const globalForDb = globalThis as unknown as { __oparnaDb?: Db };

function createDb() {
  const sqlite = new Database(readEnv().databaseUrl);
  // WAL keeps the poll loop's writes from blocking the UI's reads.
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite, { schema });
}

function getDb(): Db {
  if (!globalForDb.__oparnaDb) globalForDb.__oparnaDb = createDb();
  return globalForDb.__oparnaDb;
}

/**
 * Opened on first use rather than on import.
 *
 * Importing a module should not open a file handle or demand a validated environment — that made
 * anything transitively importing this untestable and turned a missing env var into an import-time
 * crash a long way from its cause.
 */
export const db: Db = new Proxy({} as Db, {
  get(_target, prop, receiver) {
    return Reflect.get(getDb() as object, prop, receiver);
  },
});
