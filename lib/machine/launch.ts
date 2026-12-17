import 'server-only';

import { existsSync, lstatSync, mkdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  launchCommand,
  pickSessionName,
  readPane,
  sanitizeSessionName,
  scratchNames,
  stamp,
} from './launchPane';
import { sessionBase, shortName, type StartRow, type WorktreeHome } from './remoteStart';
import { runGroup } from './runGroup';
import { attachCommand, killCommand } from './tmuxCommand';

/**
 * Launching a Remote Control session — oparna's own launcher (#76).
 *
 * oparna owns all launching: fresh starts and resuming a stored session (#78) alike, in a tmux
 * session per start, optionally in a fresh scratch worktree.
 *
 * The pane parsing and naming rules are pure, in `launchPane.ts`; this file is the tmux and git.
 */

/** How long to wait for the Remote Control banner, and how often to look. */
const READY_TIMEOUT_MS = 25_000;
const POLL_MS = 500;
/** Attempts at the trust dialog, each walking the ❯ marker at most four rows. tuned against real panes. */
const TRUST_TRIES = 3;

/**
 * The environment every subprocess gets — an allowlist, NOT oparna's own.
 *
 * Under launchd oparna's environment carries `NODE_ENV=production` and whatever Next loaded from
 * `.env` (`DATABASE_URL`, `GITHUB_TOKEN`). If no tmux server is running, `tmux new-session` STARTS
 * one with the environment it was given, and every later session on the machine inherits it — so
 * another repo's `next dev` would quietly open oparna's database. Only what tmux, git and claude
 * need goes through.
 *
 * PATH gets the usual homes of `claude` and Homebrew's `tmux`/`git` in front:
 * launchd's PATH is minimal, and a tmux server first started with a bare PATH can't find `claude`.
 */
const ENV_KEYS = [
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TERM',
  // The ssh-agent socket: without it `git fetch` over an SSH remote fails with publickey, and so
  // does every push from a session in a tmux server oparna started.
  'SSH_AUTH_SOCK',
];

export function launchEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  const dirs = [
    join(homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin').split(':'),
  ];
  env.PATH = [...new Set(dirs.filter(Boolean))].join(':');
  // Fail rather than hang on a credentials prompt nobody can see.
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

/** One command, in its own process group (so a timeout stops its children too), with the allowlist. */
function run(file: string, args: string[], timeoutMs = 10_000) {
  return runGroup(file, args, { timeoutMs, env: launchEnv() });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The last meaningful stderr line, for a problem banner. */
function lastLine(text: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (lines.at(-1) ?? '').replace(/^(fatal|error):\s*/i, '');
}

async function tmuxSessions(): Promise<Set<string>> {
  // Exits non-zero when no server is running — which is simply "no sessions".
  const r = await run('tmux', ['list-sessions', '-F', '#{session_name}']);
  return new Set(r.code === 0 ? r.stdout.split('\n').filter(Boolean) : []);
}

async function hasSession(name: string): Promise<boolean> {
  // `=` forces an exact match — bare -t also matches by prefix, so "foo" would find "foo-2".
  return (await run('tmux', ['has-session', '-t', `=${name}`])).code === 0;
}

/** NB: bare -t, not `=name` — capture-pane and send-keys take a PANE target, where `=` fails. */
async function capture(name: string): Promise<string> {
  // -J joins wrapped lines, so a URL the pane wrapped still reads as one.
  const r = await run('tmux', ['capture-pane', '-p', '-J', '-t', name]);
  return r.code === 0 ? r.stdout : '';
}

async function sendKey(name: string, key: string): Promise<void> {
  await run('tmux', ['send-keys', '-t', name, key]);
}

/**
 * Answer the folder-trust dialog. It opens with "No, exit" SELECTED — a bare Enter declines and the
 * session dies — and hides its option numbers. So walk the ❯ marker onto the Yes row, and press
 * Enter only once it is seen there. A visible stuck prompt beats a session silently declined shut.
 */
async function answerTrust(name: string): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    const state = readPane(await capture(name));
    if (state.kind !== 'trust') return false;
    if (state.yesSelected) {
      await sendKey(name, 'Enter');
      return true;
    }
    await sendKey(name, 'Down');
    await sleep(400);
  }
  return false;
}

export type LaunchResult =
  | { ok: true; session: string; url: string | null }
  /** `exists`: a tmux session by that name was already there, and was left alone. */
  | { ok: false; session: string | null; problem: string; exists?: true };

/**
 * Start `claude --permission-mode auto --remote-control` in a detached tmux session in `dir`, and
 * wait for it to come up — or, given `resumeId`, reopen that stored session the same way
 * (`--resume <id>`). The session name is used as given (made tmux-safe); collision policy is the
 * caller's — this only refuses to clobber.
 *
 * A resumed session restores the conversation, not the working tree: it opens on whatever branch
 * `dir` is on now.
 *
 * On a timeout or a lapsed login the session is LEFT RUNNING and named: a slow
 * session is not a failed one, and killing it unasked would throw away whatever it was doing.
 */
export async function launchRemoteControl({
  dir,
  sessionName,
  resumeId,
}: {
  dir: string;
  sessionName: string;
  resumeId?: string;
}): Promise<LaunchResult> {
  const session = sanitizeSessionName(sessionName);
  const command = launchCommand(resumeId);
  if (!command) return { ok: false, session: null, problem: `${resumeId} is not a session id` };
  if (!existsSync(dir)) return { ok: false, session: null, problem: `${dir} does not exist` };
  if (await hasSession(session)) {
    return {
      ok: false,
      session,
      exists: true,
      problem: `a tmux session named ${session} already exists — not clobbering it`,
    };
  }

  // A wide pane, so the banner's URL is never wrapped or cut by an 80-column default.
  const started = await run('tmux', [
    'new-session',
    '-d',
    '-s',
    session,
    '-x',
    '220',
    '-y',
    '50',
    '-c',
    dir,
    command,
  ]);
  if (started.code !== 0) {
    const why = lastLine(started.stderr);
    return {
      ok: false,
      session: null,
      problem:
        started.code === 'ENOENT'
          ? 'tmux is not installed, or not on PATH'
          : `tmux could not start the session${why ? `: ${why}` : ''}`,
    };
  }

  let trusted = false;
  let trustTries = 0;
  let sawTrust = false;
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    // A session that died (claude not on the tmux server's PATH, a bad flag) would otherwise burn
    // the whole wait and then report a misleading timeout.
    if (!(await hasSession(session))) {
      return {
        ok: false,
        session: null,
        problem: `the session exited before it was ready — check that claude is on the tmux server's PATH`,
      };
    }
    const state = readPane(await capture(session));
    if (state.kind === 'active') return { ok: true, session, url: state.url };
    if (state.kind === 'loggedOut') {
      return {
        ok: false,
        session,
        problem: `claude is logged out — run claude /login on this machine, then start again. The tmux session was left running — kill it with: ${killCommand(session)}`,
      };
    }
    if (state.kind === 'trust') {
      sawTrust = true;
      if (!trusted && trustTries < TRUST_TRIES) {
        trustTries++;
        trusted = await answerTrust(session);
      }
    }
    await sleep(POLL_MS);
  }

  return {
    ok: false,
    session,
    problem:
      sawTrust && !trusted
        ? `it is stuck on the folder-trust prompt — answer it by hand: ${attachCommand(session)}`
        : `it launched but never became ready. The tmux session was left running — attach with: ${attachCommand(session)}`,
  };
}

export type WorktreeResult =
  | { ok: true; dir: string; branch: string }
  | { ok: false; problem: string };

/**
 * A fresh scratch worktree: `git fetch origin`, then a `scratch-YYYYMMDD-HHMM` branch off
 * `origin/<default>` in `<parent>/<repo>-scratch-…`, then the links back to the checkout (#90).
 *
 * No database catch-up: migrations stay a manual step in the new worktree.
 */
export async function createScratchWorktree({
  checkout,
  repo,
  home,
  at,
}: {
  checkout: string;
  repo: string;
  home: WorktreeHome;
  at: Date;
}): Promise<WorktreeResult> {
  const fetched = await run('git', ['-C', checkout, 'fetch', '--quiet', 'origin'], 90_000);
  if (fetched.code !== 0) {
    return { ok: false, problem: `git fetch origin failed: ${lastLine(fetched.stderr) || String(fetched.code)}` };
  }

  // `origin/main` from refs/remotes/origin/HEAD; a clone that never recorded it gets `main`.
  const head = await run('git', ['-C', checkout, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const base = head.code === 0 && head.stdout.trim() ? head.stdout.trim() : 'origin/main';

  const refs = await run('git', [
    '-C',
    checkout,
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/heads/scratch-*',
  ]);
  const branches = new Set(refs.stdout.split('\n').filter(Boolean));
  const { branch, folder } = scratchNames(shortName(repo), at, (b) => branches.has(b));
  const dir = join(home.parent, folder);
  if (existsSync(dir)) return { ok: false, problem: `${dir} already exists` };

  try {
    mkdirSync(home.parent, { recursive: true });
  } catch (err) {
    return { ok: false, problem: `could not create ${home.parent}: ${(err as Error).message}` };
  }
  const added = await run('git', ['-C', checkout, 'worktree', 'add', '-b', branch, dir, base], 60_000);
  if (added.code !== 0) {
    return { ok: false, problem: `git worktree add failed: ${lastLine(added.stderr) || String(added.code)}` };
  }

  // Best effort: a missing source is skipped, and a link that can't be made never fails the start.
  // Anything git tracks is skipped too — linking it would shadow the worktree's own committed copy.
  const tracked = await trackedAmong(checkout, home.links);
  for (const file of home.links) {
    const src = join(checkout, file);
    const dst = join(dir, file);
    if (tracked.has(file) || !existsSync(src) || lexists(dst)) continue;
    try {
      mkdirSync(dirname(dst), { recursive: true });
      symlinkSync(src, dst);
    } catch {
      // nothing to do — the worktree works without it, and the session can link it by hand
    }
  }

  return { ok: true, dir, branch };
}

/**
 * Which of `paths` git tracks in `checkout` — a file itself, or anything under a folder. One
 * `ls-files` call for the whole list. A failed call counts everything as tracked: linking nothing
 * is the safe way to be wrong.
 */
async function trackedAmong(checkout: string, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const r = await run('git', ['-C', checkout, 'ls-files', '-z', '--', ...paths]);
  if (r.code !== 0) return new Set(paths);
  const files = r.stdout.split('\0').filter(Boolean);
  return new Set(paths.filter((p) => files.some((f) => f === p || f.startsWith(`${p.replace(/\/+$/, '')}/`))));
}

function lexists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

async function currentBranch(dir: string): Promise<string | null> {
  const r = await run('git', ['-C', dir, 'branch', '--show-current']);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

export type StartResult =
  | { ok: true; session: string; url: string | null; branch: string | null; worktree: boolean }
  | { ok: false; problem: string };

/**
 * Remote Start's whole start: the worktree if asked for, a session name that clobbers nothing, the
 * launch. Session names are `<repo>-YYYYMMDD-HHMM`, or the worktree's folder name;
 * either gets `-SS` if it is taken.
 */
export async function startRemoteSession({
  row,
  home,
  worktree,
  at = new Date(),
}: {
  row: StartRow;
  /** Null for a folder (#85), which starts in place only. */
  home: WorktreeHome | null;
  worktree: boolean;
  at?: Date;
}): Promise<StartResult> {
  let dir = row.path;
  let base = `${sessionBase(row)}-${stamp(at)}`;
  let branch: string | null = null;
  if (worktree && row.kind === 'folder') return { ok: false, problem: 'Not started — a folder starts in place, never in a worktree.' };
  if (worktree && home) {
    const wt = await createScratchWorktree({ checkout: row.path, repo: row.repo, home, at });
    if (!wt.ok) return { ok: false, problem: `Not started in a worktree — ${wt.problem}.` };
    dir = wt.dir;
    branch = wt.branch;
    base = dir.slice(dir.lastIndexOf('/') + 1);
  }
  const left = worktree ? ` The worktree was left at ${dir}.` : '';

  const sessions = await tmuxSessions();
  const session = pickSessionName(base, at, (n) => sessions.has(n));
  if (!session) {
    return { ok: false, problem: `Not started — a session named ${sanitizeSessionName(base)} already exists.${left}` };
  }

  const launched = await launchRemoteControl({ dir, sessionName: session });
  if (!launched.ok) {
    // A session that is still running was started, just not ready — so not "Not started".
    const problem = launched.session
      ? `${launched.problem.charAt(0).toUpperCase()}${launched.problem.slice(1)}`
      : `Not started — ${launched.problem}.`;
    return { ok: false, problem: `${problem}${left}` };
  }
  return {
    ok: true,
    session: launched.session,
    url: launched.url,
    branch: branch ?? (await currentBranch(dir)),
    worktree,
  };
}
