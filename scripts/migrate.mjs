#!/usr/bin/env node
/**
 * Apply pending migrations to the local mirror.
 *
 * Idempotent by construction: drizzle records what it has applied in its own table, so a second
 * run is a no-op. Tolerates an empty migrations directory, because the scaffold has a database
 * before it has a schema.
 */

import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

const url = process.env.DATABASE_URL?.trim() || './oparna.db';
const migrationsFolder = resolve('db/migrations');

const sqlite = new Database(url);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

const hasMigrations =
  existsSync(migrationsFolder) && readdirSync(migrationsFolder).some((f) => f.endsWith('.sql'));

if (!hasMigrations) {
  console.log(`database ready at ${url} — no migrations yet, nothing to apply`);
  sqlite.close();
  process.exit(0);
}

const db = drizzle(sqlite);
migrate(db, { migrationsFolder });
console.log(`database at ${url} is up to date`);
sqlite.close();
