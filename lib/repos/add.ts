import 'server-only';

import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { repos } from '@/db/schema';
import { graphqlPartial } from '@/lib/github/client';
import { capture } from '@/lib/machine/introspect';
import { launchEnv } from '@/lib/machine/launch';
import { runGroup } from '@/lib/machine/runGroup';
import { pollRepoNow } from '@/lib/poll';
import { parseRepoInput, suggestFolder, validateFolder } from './addInput';
import { recordCheckout, scanRoots } from './discover';
import { parseGitHubRemote } from './remote';

/**
 * Add repo (#77): paste a GitHub URL, and oparna clones it, tracks it and syncs it.
 *
 * **Nothing touches disk until GitHub has said yes.** {@link resolveAdd} is read-only — it parses,
 * asks GitHub whether the `gh` login can see the repo, and looks for a checkout that already exists
 * — and only then does {@link startClone} run `gh repo clone`. The clone runs in the background with
 * its progress on `globalThis`, because a big repo takes longer than any request should hang.
 */

export type Lookup =
  | { ok: true; repo: string; archived: boolean; defaultBranch: string | null }
  | { ok: false; error: string };

/** Everything `resolveAdd` reads from the world, so its refusals are tested without any of it. */
export type AddDeps = {
  lookup(repo: string): Promise<Lookup>;
  /** Every discovered repo and its checkout. */
  known(): Promise<{ repo: string; path: string }[]>;
  exists(path: string): Promise<boolean>;
  /** `owner/name` of the checkout at `path`, or null when it isn't one. */
  remoteOf(path: string): Promise<string | null>;
  roots: string[];
  home: string;
};

export type Resolution =
  | { kind: 'invalid'; error: string }
  | { kind: 'unreachable'; repo: string; error: string }
  | { kind: 'existing'; repo: string; path: string }
  | {
      kind: 'refused';
      repo: string;
      folder: string;
      error: string;
    }
  | {
      kind: 'clone';
      repo: string;
      archived: boolean;
      defaultBranch: string | null;
      folder: string;
      target: string;
    };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * What adding `input` would do — without doing any of it.
 *
 * `folderInput` is the folder the person typed; null means "suggest one". The answer is one of: not
 * a GitHub repo, not visible to the `gh` login, already here (point at it), a folder that won't do,
 * or a clone plan with the exact target.
 */
export async function resolveAdd(
  input: string,
  folderInput: string | null,
  deps: AddDeps,
): Promise<Resolution> {
  const parsed = parseRepoInput(input);
  if (!parsed) {
    return {
      kind: 'invalid',
      error: 'That isn’t a GitHub repo. Paste its github.com URL, or owner/name.',
    };
  }

  const found = await deps.lookup(parsed);
  if (!found.ok) return { kind: 'unreachable', repo: parsed, error: found.error };
  // GitHub's spelling, which follows renames — the folder and the row should carry the real name.
  const repo = found.repo;

  for (const k of await deps.known()) {
    if ((same(k.repo, repo) || same(k.repo, parsed)) && (await deps.exists(k.path))) {
      return { kind: 'existing', repo: k.repo, path: k.path };
    }
  }

  const proposed = folderInput ?? suggestFolder(repo.split('/')[0], await deps.known(), deps.roots);
  const check = validateFolder(proposed, deps.roots, deps.home);
  if (check.error !== null) return { kind: 'refused', repo, folder: proposed, error: check.error };

  const target = join(check.folder, repo.split('/')[1]);
  if (await deps.exists(target)) {
    const there = await deps.remoteOf(target);
    if (there && same(there, repo)) return { kind: 'existing', repo, path: target };
    return {
      kind: 'refused',
      repo,
      folder: check.folder,
      error: `${target} already exists${there ? ` and holds ${there}` : ''}. Choose another folder.`,
    };
  }

  return {
    kind: 'clone',
    repo,
    archived: found.archived,
    defaultBranch: found.defaultBranch,
    folder: check.folder,
    target,
  };
}

/**
 * Add found the repo already on this machine: make sure it is recorded, and show it.
 *
 * Pasting a repo's URL is asking to see it, the same as a clone — which ends `shown` — so an
 * existing checkout that was hidden (by hand, or by the 60-day rule) is shown too. Otherwise "Start
 * a session" leads to a Remote Start list without it. Returns the key it is recorded under.
 */
export async function adoptExisting(res: { repo: string; path: string }): Promise<string> {
  const known = await db.select({ repo: repos.repo }).from(repos);
  let key = known.find((k) => same(k.repo, res.repo))?.repo ?? null;
  // Found by its folder, not its row: a checkout the scan hasn't seen yet.
  if (key === null) key = (await recordCheckout(res.path))?.repo ?? null;
  if (key === null) return res.repo;
  // `path` too: Add can find the repo in a folder other than the one its row names (the old one is
  // gone), and Remote Start drops a row whose path doesn't exist until the next scan fixes it.
  await db.update(repos).set({ visibility: 'shown', path: res.path }).where(eq(repos.repo, key));
  return key;
}

/* ─────────────────────────────  the real world  ───────────────────────────── */

const LOOKUP = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { nameWithOwner isArchived defaultBranchRef { name } }
}`;

type LookupData = {
  repository: {
    nameWithOwner: string;
    isArchived: boolean;
    defaultBranchRef: { name: string } | null;
  } | null;
};

/** Ask GitHub, as the `gh` login, whether it can see `repo`. */
export async function lookupRepo(repo: string): Promise<Lookup> {
  const [owner, name] = repo.split('/');
  try {
    const { data, errors } = await graphqlPartial<LookupData>(LOOKUP, { owner, name });
    if (!data.repository) {
      const typed = errors[0]?.type;
      return {
        ok: false,
        error:
          !typed || typed === 'NOT_FOUND' || typed === 'FORBIDDEN'
            ? `The gh login can’t see ${repo} — it doesn’t exist, or this account has no access.`
            : `GitHub wouldn’t say about ${repo}: ${errors[0]?.message ?? typed}`,
      };
    }
    return {
      ok: true,
      repo: data.repository.nameWithOwner,
      archived: data.repository.isArchived,
      defaultBranch: data.repository.defaultBranchRef?.name ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Couldn’t check ${repo} on GitHub: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export function realDeps(): AddDeps {
  return {
    lookup: lookupRepo,
    known: () => db.select({ repo: repos.repo, path: repos.path }).from(repos),
    exists,
    remoteOf: async (path) => {
      const r = await capture('git', ['-C', path, 'remote', 'get-url', 'origin']);
      return r.error ? null : parseGitHubRemote(r.stdout);
    },
    roots: scanRoots(),
    home: homedir(),
  };
}

/* ─────────────────────────────  the background clone  ───────────────────────────── */

export type AddPhase = 'checking' | 'cloning' | 'syncing' | 'ready' | 'failed';

export type AddJob = {
  id: string;
  repo: string;
  target: string;
  phase: AddPhase;
  error: string | null;
  /** The first sync's failure — the clone stands, so this is a note, not a failed job. */
  syncError: string | null;
  startedAt: number;
};

declare global {
  var __oparnaAddJobs: Map<string, AddJob> | undefined;
}

function jobs(): Map<string, AddJob> {
  globalThis.__oparnaAddJobs ??= new Map();
  return globalThis.__oparnaAddJobs;
}

/** Finished jobs are kept this long, so the progress view can still say how it ended. */
const KEEP_MS = 60 * 60 * 1000;

/** `gh repo clone` gets this long; a large repo over a slow link is the case it's sized for. */
const CLONE_TIMEOUT_MS = 10 * 60 * 1000;

export function getAddJob(id: string): AddJob | null {
  return jobs().get(id) ?? null;
}

/**
 * The environment `gh` and `git` get: launch's allowlist, plus what a clone needs to authenticate.
 * Never oparna's own — `DATABASE_URL` and `GITHUB_TOKEN` stay out — and never a prompt: with no
 * terminal, a question would hang until the timeout.
 */
function cloneEnv(): Record<string, string> {
  const env = launchEnv();
  for (const key of ['SSH_AUTH_SOCK', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME', 'GH_HOST']) {
    const v = process.env[key];
    if (v !== undefined) env[key] = v;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GH_PROMPT_DISABLED = '1';
  return env;
}

function lastLine(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines[lines.length - 1] ?? '';
}

/**
 * Clone, record as shown, sync — each step moving the job's phase. A second Add for a repo whose
 * clone is still running gets that job rather than a second clone into the same folder.
 */
export function startClone(plan: Extract<Resolution, { kind: 'clone' }>): AddJob {
  const now = Date.now();
  for (const [id, j] of jobs()) {
    if ((j.phase === 'ready' || j.phase === 'failed') && now - j.startedAt > KEEP_MS) jobs().delete(id);
  }
  for (const j of jobs().values()) {
    if (same(j.repo, plan.repo) && j.phase !== 'ready' && j.phase !== 'failed') return j;
  }

  const job: AddJob = {
    id: randomUUID().slice(0, 8),
    repo: plan.repo,
    target: plan.target,
    phase: 'cloning',
    error: null,
    syncError: null,
    startedAt: now,
  };
  jobs().set(job.id, job);
  void runClone(job);
  return job;
}

async function runClone(job: AddJob): Promise<void> {
  try {
    const r = await runGroup('gh', ['repo', 'clone', job.repo, job.target], {
      timeoutMs: CLONE_TIMEOUT_MS,
      env: cloneEnv(),
    });
    if (r.code !== 0) {
      job.phase = 'failed';
      job.error =
        r.code === 'ETIMEDOUT'
          ? `The clone took longer than ${CLONE_TIMEOUT_MS / 60_000} minutes and was stopped.`
          : r.code === 'ENOENT'
            ? 'gh isn’t installed where oparna can find it.'
            : `gh repo clone failed: ${lastLine(r.stderr) || `exit ${r.code}`}`;
      return;
    }

    job.phase = 'syncing';
    const recorded = await recordCheckout(job.target);
    if (!recorded) {
      job.phase = 'failed';
      job.error = `Cloned into ${job.target}, but it has no GitHub origin oparna can read.`;
      return;
    }
    job.repo = recorded.repo;
    // Added on purpose is shown on purpose — a repo with no commits in 60 days would otherwise be
    // hidden the moment it arrived.
    await db.update(repos).set({ visibility: 'shown' }).where(eq(repos.repo, recorded.repo));

    const pass = await pollRepoNow(recorded.repo);
    job.syncError = pass.results.find((x) => x.error)?.error ?? null;
    job.phase = 'ready';
  } catch (err) {
    job.phase = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
  }
}
