import 'server-only';

import { existsSync } from 'node:fs';

import { isRunning, listSessions, repoRootFor } from './introspect';
import { scanTranscripts, type LabelSource, type TranscriptSummary } from './transcripts';

/**
 * Stored Claude sessions, arranged for picking one back up.
 *
 * **The whole point is the case where nothing is running.** When the machine loses power every tmux
 * session and every Claude session inside it dies at once, and what is left is the question "which
 * one was I on". The transcripts are all still on disk; the terminal's picker is the only thing
 * that can find them, and the terminal is exactly where you are not.
 *
 * **This reads ended conversations; `lanes.ts` reads running processes.** Same screen family,
 * opposite data sources, and conflating them is the one mistake that would make both wrong.
 */

export type StoredSession = {
  sessionId: string;
  cwd: string;
  /** What to call it: its own title where it has one, otherwise the best thing it said. */
  title: string;
  titleSource: LabelSource;
  branch: string | null;
  lastRun: number;
  bytes: number;
  /** Its working directory is gone — almost always a reaped worktree. */
  stranded: boolean;
  /** A live process is holding this session right now. */
  running: { pid: number; name: string } | null;
  /** Why it cannot be resumed, or null when it can. */
  resumeBlockedBy: string | null;
};

export type SessionRepoGroup = { root: string; name: string; sessions: StoredSession[] };

export type SessionsView = {
  /** Sessions whose directory still exists, under the repo that directory belongs to. */
  repos: SessionRepoGroup[];
  /**
   * Sessions whose directory is gone, kept apart rather than merely flagged.
   *
   * A quarter of the corpus is in this state and the share grows every time a worktree is reaped,
   * so mixing them in would make the list read as a museum. They are still listed: a conversation
   * you can no longer resume is one you can still want to find.
   */
  stranded: StoredSession[];
  /** How many transcripts were read. */
  scanned: number;
  /**
   * Transcripts holding nothing a person could recognise — no title, no recorded prompt, nothing
   * ever said. Counted rather than listed: 59 of 547 here, and a row that says nothing is a row
   * that pushes the ones that say something off the screen.
   */
  unnamed: number;
  /** Named sessions older than the window, so the screen can say what it is not showing. */
  hidden: number;
  /** The window applied, in days. Null means everything. */
  windowDays: number | null;
  errors: string[];
};

/**
 * How far back the screen looks by default.
 *
 * **A default, never a limit** — `all` is one tap away and nothing is unreachable. The whole corpus
 * is 488 named sessions, which is a scroll marathon on the device this is read from; 30 days is 146
 * rows across 17 repos, and 7 days is 41. Both jobs this screen exists for live inside that window:
 * the sessions a power cut took were running, and a session parked waiting on someone is parked in
 * days, not months. Trimming the corpus rather than the feature is the cut #43's appetite names.
 */
export const WINDOWS: readonly (number | null)[] = [7, 30, null];
export const DEFAULT_WINDOW_DAYS = 30;

/** `?since=7` / `?since=all`. Anything else falls back to the default rather than erroring. */
export function resolveWindow(since: string | undefined): number | null {
  if (since === 'all') return null;
  const days = Number(since);
  return WINDOWS.includes(days) ? days : DEFAULT_WINDOW_DAYS;
}

/**
 * "3d ago", at the scale a session corpus actually spans.
 *
 * The list header's `ago` tops out at days because a board poll that is days old is already an
 * emergency. Here months are normal, so the scale runs to weeks and the unit carries the meaning.
 */
export function lastRunLabel(at: number, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}

/**
 * Why a session cannot be picked up, or null when it can.
 *
 * **Both refusals name their reason** rather than hiding the control, for the same reason #42's
 * reap guard does: a button that is simply absent sends you to the terminal to find out why.
 */
export function resumeBlockedReason(s: Omit<StoredSession, 'resumeBlockedBy'>): string | null {
  if (s.stranded) return 'its working directory no longer exists';
  if (s.running) return `it is running right now (pid ${s.running.pid})`;
  return null;
}

function shortName(root: string): string {
  return root.split('/').filter(Boolean).pop() ?? root;
}

/** Newest first — the ordering the question "which one was I on" actually wants. */
function byRecency(a: StoredSession, b: StoredSession): number {
  return b.lastRun - a.lastRun;
}

function named(t: TranscriptSummary): t is TranscriptSummary & {
  cwd: string;
  label: string;
  labelSource: LabelSource;
} {
  return !!t.cwd && !!t.label && !!t.labelSource;
}

/** Every stored session on this machine, within the window. Read live; never mirrored. */
export async function sessionsView(windowDays: number | null = DEFAULT_WINDOW_DAYS): Promise<SessionsView> {
  const errors: string[] = [];

  const { transcripts, error: scanError } = scanTranscripts();
  if (scanError) errors.push(`could not read the transcript store: ${scanError}`);

  // The live roster, so a session someone is in right now is never offered as a resume. Ghosts are
  // filtered by pid: entries survive a crash, and `claude agents --json` will report them.
  const { sessions: live, error: rosterError } = await listSessions();
  if (rosterError) {
    errors.push(
      `could not read the live session roster (${rosterError}) — a session that is running right ` +
        `now may be offered as a resume`,
    );
  }
  const running = new Map(
    live.filter((s) => isRunning(s.pid)).map((s) => [s.sessionId, { pid: s.pid, name: s.name }]),
  );

  const named_ = transcripts.filter(named);
  // Windowed BEFORE grouping, so a repo whose every session fell outside it does not draw an empty
  // band. The corpus counts below still describe the whole store, which is what makes the line
  // saying what is hidden honest.
  const cut = windowDays === null ? -Infinity : Date.now() - windowDays * 86_400_000;
  const usable = named_.filter((t) => t.lastRun >= cut);

  // One git call per DISTINCT directory that still exists. 547 transcripts live in 133 directories,
  // of which 34 exist, so this is a few dozen calls rather than a few hundred.
  const dirs = [...new Set(usable.map((t) => t.cwd))];
  const here = dirs.filter((d) => existsSync(d));
  const rootOf = new Map<string, string>();
  await Promise.all(
    here.map(async (d) => {
      // A directory that exists but is not in a repo groups under itself — it is still somewhere
      // you worked, and dropping it would lose the session.
      rootOf.set(d, (await repoRootFor(d)) ?? d);
    }),
  );

  const stranded: StoredSession[] = [];
  const byRoot = new Map<string, SessionRepoGroup>();

  for (const t of usable) {
    const root = rootOf.get(t.cwd) ?? null;
    const partial = {
      sessionId: t.sessionId,
      cwd: t.cwd,
      title: t.label,
      titleSource: t.labelSource,
      branch: t.branch,
      lastRun: t.lastRun,
      bytes: t.bytes,
      stranded: root === null,
      running: running.get(t.sessionId) ?? null,
    };
    const session: StoredSession = { ...partial, resumeBlockedBy: resumeBlockedReason(partial) };

    if (root === null) {
      stranded.push(session);
      continue;
    }
    const group = byRoot.get(root) ?? { root, name: shortName(root), sessions: [] };
    group.sessions.push(session);
    byRoot.set(root, group);
  }

  for (const group of byRoot.values()) group.sessions.sort(byRecency);
  stranded.sort(byRecency);

  return {
    // Repos in order of their freshest session, not alphabetically: after a power cut the repo you
    // were in is the one that has to be at the top.
    repos: [...byRoot.values()].sort((a, b) => b.sessions[0].lastRun - a.sessions[0].lastRun),
    stranded,
    scanned: transcripts.length,
    unnamed: transcripts.length - named_.length,
    hidden: named_.length - usable.length,
    windowDays,
    errors,
  };
}
