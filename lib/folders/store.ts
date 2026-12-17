import 'server-only';

import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';

import { asc, eq } from 'drizzle-orm';

import { db } from '@/db';
import { folders, type FolderRow } from '@/db/schema';
import { checkFolder, type FolderCheck } from './validate';

/**
 * The hand-kept folder list (#85): read, add, remove. Remote Start and Settings → Repos read it live.
 */

export async function listFolders(): Promise<FolderRow[]> {
  return db.select().from(folders).orderBy(asc(folders.path));
}

/** What is at `path` right now — the one fs question the validator and both screens ask. */
export function pathKind(path: string): 'dir' | 'file' | null {
  try {
    return statSync(path).isDirectory() ? 'dir' : 'file';
  } catch {
    return null;
  }
}

/** Where `path` really is, symlinks followed — null when nothing is there (#89). */
export function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

/** Check and, if it passes, store. The check is the validator's; this only does the I/O. */
export async function addFolder(input: unknown): Promise<FolderCheck> {
  const existing = (await listFolders()).map((f) => f.path);
  const check = checkFolder(input, { home: homedir(), kind: pathKind, existing, realpath: realPath });
  if (check.ok) await db.insert(folders).values({ path: check.path }).onConflictDoNothing();
  return check;
}

/** Only an exact stored path matches — the form posts back what the row showed. */
export async function removeFolder(path: string): Promise<void> {
  await db.delete(folders).where(eq(folders.path, path));
}
