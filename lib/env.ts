/**
 * Environment validation, and where the GitHub credential comes from.
 *
 * The commission's whole failure mode here is silence: a missing credential produces an empty list
 * three issues later rather than an error at boot. So this fails loudly, names the specific thing
 * that is missing, and refuses to degrade.
 *
 * The token is deliberately **not** part of {@link readEnv}: the database, URLs and discovery never
 * need it, and a machine with no credential yet should still open the app and say what is wrong.
 */

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';

export type Env = {
  /**
   * The host other devices reach this machine at, for links to dev servers on other ports. Optional:
   * when unset, those links use the host the browser itself came in on — see `lib/urls.ts`.
   */
  devBaseUrl: string | null;
  /** Path to the SQLite mirror. */
  databaseUrl: string;
};

let cached: Env | null = null;

export function readEnv(): Env {
  if (cached) return cached;

  cached = {
    devBaseUrl: process.env.DEV_BASE_URL?.trim() || null,
    databaseUrl: process.env.DATABASE_URL?.trim() || './oparna.db',
  };
  return cached;
}

/** Test seam — lets a test reset the memoised read. */
export function resetEnvCache(): void {
  cached = null;
}

/* ─────────────────────────────────  the GitHub credential  ───────────────────────────────── */

export type TokenSource = 'env' | 'gh';

export type GithubToken = { token: string; source: TokenSource };

/** What to do when there is no credential at all — the one sentence the UI and the probe show. */
export const NO_CREDENTIAL_MESSAGE =
  'No GitHub credential: run `gh auth login` on this machine (or set GITHUB_TOKEN in .env), ' +
  'then restart oparna.';

export class NoCredentialError extends Error {
  constructor(detail?: string) {
    super(detail ? `${NO_CREDENTIAL_MESSAGE} (${detail})` : NO_CREDENTIAL_MESSAGE);
    this.name = 'NoCredentialError';
  }
}

/**
 * Where `gh` might live. launchd agents get a bare PATH (`/usr/bin:/bin:…`), so PATH alone misses
 * a Homebrew install — the two Homebrew prefixes are tried after it.
 */
const GH_FALLBACKS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];

const run = promisify(execFile);

function ghCandidates(): string[] {
  const onPath = (process.env.PATH ?? '')
    .split(':')
    .filter(Boolean)
    .map((dir) => `${dir.replace(/\/$/, '')}/gh`);
  return [...new Set([...onPath, ...GH_FALLBACKS])].filter((p) => existsSync(p));
}

async function tokenFromGh(): Promise<string> {
  const candidates = ghCandidates();
  if (candidates.length === 0) throw new NoCredentialError('`gh` is not installed or not on PATH');

  let lastError = '';
  for (const gh of candidates) {
    try {
      const { stdout } = await run(gh, ['auth', 'token', '--hostname', 'github.com'], {
        timeout: 10_000,
      });
      const token = stdout.trim();
      if (token) return token;
      lastError = '`gh auth token` printed nothing';
    } catch (err) {
      const e = err as { stderr?: string; message?: string };
      lastError = (e.stderr || e.message || String(err)).trim().split('\n')[0];
    }
  }
  throw new NoCredentialError(`\`gh auth token\` failed: ${lastError}`);
}

let tokenPromise: Promise<GithubToken> | null = null;

async function resolveToken(): Promise<GithubToken> {
  const fromEnv = process.env.GITHUB_TOKEN?.trim();
  if (fromEnv) return { token: fromEnv, source: 'env' };
  return { token: await tokenFromGh(), source: 'gh' };
}

/**
 * The GitHub token, and where it came from: `GITHUB_TOKEN` when set (an override, for a machine
 * without `gh`), otherwise the `gh` CLI's login. Cached for the process; a failed resolve is not
 * cached, so `gh auth login` takes effect on the next call without a restart.
 */
export async function githubToken(): Promise<GithubToken> {
  if (!tokenPromise) {
    tokenPromise = resolveToken().catch((err) => {
      tokenPromise = null;
      throw err;
    });
  }
  return tokenPromise;
}

/** Forget the cached token — called once on a 401, so a rotated `gh` login is picked up. */
export function invalidateGithubToken(): void {
  tokenPromise = null;
}
