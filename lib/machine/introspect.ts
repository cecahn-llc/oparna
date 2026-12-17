import 'server-only';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Everything macOS-specific, behind one boundary.
 *
 * This is the only module that knows about `lsof`, `claude` or the shape of a process table. It runs
 * on exactly one machine, so writing it cross-platform now would be speculative — but keeping the
 * platform knowledge in one file means a Linux path (`ss`, `/proc`) is a swap rather than a rewrite.
 *
 * **Everything here is read live and never mirrored.** Machine state is true for seconds; a row in
 * SQLite would be stale before it rendered, and a stale list of what to kill is worse than a slow
 * one. That is the opposite of the board data, deliberately.
 *
 * **Nothing here throws.** The Machine plane answers "what is running", and a screen that renders
 * nothing because one subprocess was unavailable answers it worse than a screen that renders what it
 * could find. Failures come back as empty results with the reason on the object.
 */

/** How long any single subprocess gets before it is abandoned. */
const TIMEOUT_MS = 4000;

/**
 * Run a command and keep its stdout — the one subprocess primitive for short reads.
 *
 * Exported for repo discovery (`lib/repos/discover.ts`), which needs the same never-throw, 4-second
 * contract for its `git` calls: a checkout git chokes on is a checkout skipped, never a scan that
 * dies halfway and leaves the table half-stamped.
 */
export async function capture(
  cmd: string,
  args: string[],
): Promise<{ stdout: string; error: string | null }> {
  try {
    const { stdout } = await run(cmd, args, { timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
    return { stdout, error: null };
  } catch (err) {
    // `lsof` exits non-zero when it simply matched nothing, which is not an error worth surfacing.
    const e = err as { stdout?: string; code?: number; message?: string };
    if (typeof e.stdout === 'string' && e.stdout.length > 0) return { stdout: e.stdout, error: null };
    return { stdout: '', error: e.message ?? 'failed' };
  }
}

export type Listener = {
  pid: number;
  command: string;
  ports: number[];
  /** The process's working directory, or null when it could not be read. */
  cwd: string | null;
};

/**
 * Every process listening on a TCP port, with its ports collapsed onto it.
 *
 * **The row is a PROCESS, not a port**, and that is load-bearing rather than tidy. One PID routinely
 * owns several listeners — a wrangler dev server here holds 58147, 58151 and 64586 — so a
 * port-as-row model draws the same server three times and offers two links that go nowhere.
 */
export async function listListeners(): Promise<{ listeners: Listener[]; error: string | null }> {
  const { stdout, error } = await capture('lsof', ['-iTCP', '-sTCP:LISTEN', '-n', '-P']);
  if (error) return { listeners: [], error };

  const byPid = new Map<number, Listener>();

  for (const line of stdout.split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 9) continue;

    const pid = Number(cols[1]);
    const port = Number(cols[8].split(':').pop());
    if (!Number.isFinite(pid) || !Number.isFinite(port)) continue;

    const existing = byPid.get(pid);
    if (existing) {
      if (!existing.ports.includes(port)) existing.ports.push(port);
    } else {
      byPid.set(pid, { pid, command: cols[0], ports: [port], cwd: null });
    }
  }

  // One `lsof` call per process for its cwd. Deliberately not folded into the call above: `lsof`
  // cannot report a network file and a cwd in the same row, and the alternative — parsing a combined
  // `-Fn` stream — was tried and is far easier to get subtly wrong than N small calls on a machine
  // with twenty listeners.
  await Promise.all(
    [...byPid.values()].map(async (l) => {
      const { stdout: out } = await capture('lsof', ['-a', '-p', String(l.pid), '-d', 'cwd', '-Fn']);
      const cwd = out
        .split('\n')
        .find((line) => line.startsWith('n'))
        ?.slice(1);
      l.cwd = cwd && cwd.length > 0 ? cwd : null;
      l.ports.sort((a, b) => a - b);
    }),
  );

  return { listeners: [...byPid.values()], error: null };
}

export type Session = {
  pid: number;
  cwd: string;
  sessionId: string;
  /** Claude Code's own name for it — what you would recognise it by. */
  name: string;
  status: string;
  kind: string;
  startedAt: number;
  /**
   * The tmux session it runs in — null when it is not in tmux (#62). Filled by the Machine plane
   * after the roster is read, not by `listSessions`, which stays a plain read of `claude agents`.
   */
  tmux?: string | null;
};

/**
 * The live Claude session roster.
 *
 * `claude agents --json` is the form that works without a TTY; the interactive one refuses outright.
 * It reports RUNNING processes only and will never show a stored transcript, which is a different
 * data source entirely and #43's subject — conflating them would make a list of things you can stop
 * include things that already stopped.
 */
export async function listSessions(): Promise<{ sessions: Session[]; error: string | null }> {
  const { stdout, error } = await capture('claude', ['agents', '--json']);
  if (error) return { sessions: [], error };

  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!Array.isArray(parsed)) return { sessions: [], error: 'unexpected shape' };

    return {
      sessions: parsed
        .filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null)
        .map((a) => ({
          pid: Number(a.pid),
          cwd: String(a.cwd ?? ''),
          sessionId: String(a.sessionId ?? ''),
          name: String(a.name ?? ''),
          status: String(a.status ?? 'unknown'),
          kind: String(a.kind ?? ''),
          startedAt: Number(a.startedAt ?? 0),
        }))
        .filter((s) => Number.isFinite(s.pid) && s.cwd.length > 0),
      error: null,
    };
  } catch {
    return { sessions: [], error: 'could not parse the session roster' };
  }
}

export type RepoInfo = {
  /** The canonical repo root — shared by every worktree of it. */
  root: string;
  /** This checkout's own path. Equals `root` for the primary checkout. */
  path: string;
  branch: string | null;
  isWorktree: boolean;
  dirty: boolean;
  unpushed: number;
};

/**
 * What git knows about a directory, or null when it is not in a repo at all.
 *
 * **`--git-common-dir` is what makes grouping work.** It resolves any worktree back to its canonical
 * repo wherever it lives — worktree paths are siblings of the checkout rather than nested under it,
 * so a prefix match would miss them.
 *
 * It doubles as the dev-server classifier. A process whose cwd is in a repo is work; one at `/` or
 * `$HOME` is the system. Measured against every listener on this machine, that separates
 * ControlCenter, rapportd, Pen, Pylance and the VS Code server from every real dev server, without a
 * list of names to maintain.
 */
export async function repoInfoFor(dir: string): Promise<RepoInfo | null> {
  const { stdout: common, error } = await capture('git', [
    '-C',
    dir,
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  if (error || !common.trim()) return null;

  const root = common.trim().replace(/\/\.git$/, '');

  const [toplevel, branch, status, ahead, gitDir] = await Promise.all([
    capture('git', ['-C', dir, 'rev-parse', '--show-toplevel']),
    capture('git', ['-C', dir, 'branch', '--show-current']),
    capture('git', ['-C', dir, 'status', '--porcelain']),
    capture('git', ['-C', dir, 'log', '--oneline', '@{u}..']),
    capture('git', ['-C', dir, 'rev-parse', '--git-dir']),
  ]);

  return {
    root,
    path: toplevel.stdout.trim() || dir,
    branch: branch.stdout.trim() || null,
    isWorktree: gitDir.stdout.includes('/worktrees/'),
    dirty: status.stdout.trim().length > 0,
    // No upstream is not "nothing unpushed" — but it is also not a number, and reporting 0 for it
    // would let a branch that has never been pushed read as fully pushed. The reap guard treats a
    // missing upstream as unpushed via `branch === null || unpushed > 0`.
    unpushed: ahead.stdout.trim() ? ahead.stdout.trim().split('\n').length : 0,
  };
}

/**
 * Is this pid still there?
 *
 * Signal 0 tests for existence without delivering anything. **The session registry keeps ghosts** —
 * entries under `~/.claude/sessions/` survive a crash, so the roster can name a session whose
 * process is long gone — and calling one of those "still running" is what would hide a stored
 * session behind a resume it did not need.
 */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Just the canonical repo root for a directory, or null when it is not in a repo.
 *
 * `repoInfoFor` answers the same question with six git calls, because a lane needs its branch and
 * its dirty state too. Grouping several hundred stored sessions needs only the root, and one call
 * per distinct directory is the difference between 36 ms and something worth thinking about.
 */
export async function repoRootFor(dir: string): Promise<string | null> {
  const { stdout, error } = await capture('git', [
    '-C',
    dir,
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  if (error || !stdout.trim()) return null;
  return stdout.trim().replace(/\/\.git$/, '');
}

/* ─────────────────────────────────────  tmux  ───────────────────────────────────── */

/** How far up the process tree a session may sit below its pane — far more than any real nesting. */
const MAX_HOPS = 32;

/**
 * Which tmux session holds this process, from two snapshots (#62).
 *
 * A pane's pid is the shell tmux started in it; a Claude process is that shell's child, or further
 * down when it was launched through a script. So walk the pid's parents until one is a pane. Pure,
 * so the walk is tested without a shell. Null when no ancestor is a pane — a session started in a
 * VS Code terminal or a bare SSH shell, which the page names as "not in tmux".
 */
export function resolveTmux(
  pid: number,
  parentOf: ReadonlyMap<number, number>,
  paneSession: ReadonlyMap<number, string>,
): string | null {
  let current: number | undefined = pid;
  const seen = new Set<number>();
  for (let hop = 0; current !== undefined && hop <= MAX_HOPS; hop++) {
    const session = paneSession.get(current);
    if (session !== undefined) return session;
    // pid 1 is launchd: the top of the tree, and the parent of every daemonised tmux server.
    if (current <= 1 || seen.has(current)) return null;
    seen.add(current);
    current = parentOf.get(current);
  }
  return null;
}

/**
 * `tmux list-panes -a -F '#{pane_pid} #{session_name}'` → pane pid → session name.
 *
 * **Split on the first space, never on a tab.** Under launchd oparna has no locale, and without a
 * UTF-8 locale tmux escapes control characters in format output — a tab separator comes back as
 * `_`, every line fails to parse, and every session reads "not in tmux" in production while working
 * perfectly from a shell. A pane pid is all digits, so the first space is unambiguous, and a session
 * name may contain spaces of its own.
 */
export function parsePanes(stdout: string): Map<number, string> {
  const paneSession = new Map<number, string>();
  for (const line of stdout.split('\n')) {
    const space = line.indexOf(' ');
    if (space <= 0) continue;
    const panePid = Number(line.slice(0, space));
    if (Number.isInteger(panePid) && panePid > 0) paneSession.set(panePid, line.slice(space + 1));
  }
  return paneSession;
}

/**
 * Every given pid's tmux session name, or null.
 *
 * Two commands for the whole roster — one `ps` snapshot, one `tmux list-panes -a` — never one per
 * session. **Never throws and never reports an error**: no tmux server running is the ordinary
 * "nothing is in tmux" answer, not a fault worth a warning band.
 */
export async function tmuxSessionsByPid(pids: readonly number[]): Promise<Map<number, string | null>> {
  const out = new Map<number, string | null>(pids.map((p) => [p, null]));
  if (pids.length === 0) return out;

  const [ps, panes] = await Promise.all([
    capture('ps', ['-A', '-o', 'pid=,ppid=']),
    capture('tmux', ['list-panes', '-a', '-F', '#{pane_pid} #{session_name}']),
  ]);
  if (ps.error || panes.error) return out;

  const parentOf = new Map<number, number>();
  for (const line of ps.stdout.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (Number.isFinite(pid) && Number.isFinite(ppid)) parentOf.set(pid, ppid);
  }

  const paneSession = parsePanes(panes.stdout);

  for (const pid of pids) out.set(pid, resolveTmux(pid, parentOf, paneSession));
  return out;
}
