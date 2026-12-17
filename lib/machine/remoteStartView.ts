import 'server-only';

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

import { max } from 'drizzle-orm';

import { db } from '@/db';
import { remoteStarts } from '@/db/schema';
import { listFolders, pathKind, realPath } from '@/lib/folders/store';
import { launchEnv } from '@/lib/machine/launch';
import { runGroup } from '@/lib/machine/runGroup';
import { listRepos } from '@/lib/repos/store';
import {
  buildStartRows,
  findStartRow,
  folderKey,
  listableFolders,
  resolveWorktreeHome,
  type LastStarts,
  type StartCandidate,
  type StartRow,
  type WorktreeHome,
} from './remoteStart';

export type RemoteStartView = {
  rows: StartRow[];
  /** Sources that could not be read, named — never rendered as emptiness. */
  errors: string[];
};

/** oparna's own starts, latest per repo, as epoch ms. */
async function ownStarts(): Promise<LastStarts> {
  const rows = await db
    .select({ repo: remoteStarts.repo, at: max(remoteStarts.at) })
    .from(remoteStarts)
    .groupBy(remoteStarts.repo);
  return new Map(rows.filter((r) => r.at !== null).map((r) => [r.repo, (r.at as number) * 1000]));
}

/**
 * Every visible discovered repo whose checkout is on this machine, and every added folder (#85)
 * that exists, with when each was last remote-started.
 *
 * **Read live, never mirrored**, like the rest of the machine plane: a start that happened in
 * the last minute has to be at the top of this list now.
 */
export async function remoteStartView(): Promise<RemoteStartView> {
  const errors: string[] = [];
  const [repos, starts, added] = await Promise.all([listRepos(), ownStarts(), listFolders()]);

  const listed = repos.filter((r) => r.visible && existsSync(r.path));
  // Every discovered path, hidden repos included — a folder at a hidden repo's checkout stays hidden.
  const folderPaths = listableFolders(
    added.map((f) => f.path),
    repos.map((r) => r.path),
    { isDir: (p) => pathKind(p) === 'dir', home: homedir(), real: realPath },
  );
  const candidates: StartCandidate[] = [
    ...listed.map((r) => ({ repo: r.repo, path: r.path, lastCommitAt: r.lastCommitAt })),
    ...(await Promise.all(
      folderPaths.map(async (path) => ({
        repo: folderKey(path),
        kind: 'folder' as const,
        path,
        lastCommitAt: await lastCommit(path),
      })),
    )),
  ];
  return { rows: buildStartRows(candidates, starts, homedir()), errors };
}

/**
 * A folder's newest commit, when it is (inside) a git work tree — unix seconds, or null for a plain
 * directory. Read per view: the list is a handful of folders, and a stored value would go stale.
 */
async function lastCommit(dir: string): Promise<number | null> {
  const r = await runGroup('git', ['-C', dir, 'log', '-1', '--format=%ct'], { timeoutMs: 5_000, env: launchEnv() });
  const n = r.code === 0 ? Number.parseInt(r.stdout.trim(), 10) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * What a start may target: the repo or folder re-resolved against the live list — never trusted from the
 * form — and where its worktrees go. Null for anything not listed right now.
 */
export async function startTarget(
  repo: unknown,
): Promise<{ row: StartRow; home: WorktreeHome | null } | null> {
  const view = await remoteStartView();
  const row = findStartRow(view.rows, repo);
  if (!row) return null;
  // A folder starts in place only, so it has no worktree home at all.
  return { row, home: row.kind === 'folder' ? null : resolveWorktreeHome(row.path) };
}

/** Record a start that came up. A failed write never fails a session that is already running. */
export async function recordStart(start: {
  repo: string;
  at: Date;
  worktree: boolean;
  session: string;
  url: string | null;
}): Promise<void> {
  try {
    await db.insert(remoteStarts).values({
      repo: start.repo,
      at: Math.floor(start.at.getTime() / 1000),
      worktree: start.worktree,
      session: start.session,
      url: start.url,
    });
  } catch (err) {
    // The session is up regardless; only the order loses one entry.
    console.error('remote start: could not record the start', err);
  }
}
