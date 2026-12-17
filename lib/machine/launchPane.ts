/**
 * The pure half of launching a Remote Control session (#76): reading the tmux pane, and naming
 * sessions, branches and worktree folders. No subprocess here, so every rule is unit-tested;
 * `launch.ts` does the tmux and git around it.
 *
 * The hard-won parts — the trust dialog that opens on "No, exit", the URL banner, the lapsed-login
 * markers — are findings from driving real Claude Code panes, kept verbatim.
 */

/*
 * UI strings scraped from the Claude Code TUI — the ONLY coupling to Claude Code's rendering. When
 * an update breaks launching, re-check these first. Verified against Claude Code 2.1.258–259.
 */

/** The Remote Control banner; carries the URL. A substring — resumed sessions prefix it with `/`. */
export const MARK_ACTIVE = 'remote-control is active';
/** The folder-trust dialog a directory Claude Code has never seen opens on. */
export const MARK_TRUST = 'trust this folder';
/** The row to move the ❯ marker onto before pressing Enter. */
const TRUST_YES = /❯.*Yes, I trust this folder/;
/**
 * A lapsed claude.ai login. Seen 2026-11-18: "Login expired · Please run /login", "/remote-control
 * requires a claude.ai subscription. Run /login", "OAuth token unavailable — run /login".
 */
const MARK_LOGIN = /run \/login|login expired|not logged in|oauth token unavailable/i;
/**
 * A WARNING, not a lapse: "⚠ Your login expires in 1 day · run /login to renew" (seen 2026-12-15 on
 * 2.1.348, printed above the banner). It carries "run /login", so without this a session caught
 * before the banner painted would be reported logged out while it was coming up fine.
 */
const LOGIN_WARNING = /login expires in/i;
const SESSION_URL = /https:\/\/claude\.ai\/code\/session_[A-Za-z0-9]+/;

export type PaneState =
  /** Remote Control is up. `url` is null when the banner showed but the link could not be read. */
  | { kind: 'active'; url: string | null }
  /** The folder-trust dialog. `yesSelected`: the ❯ marker is on "Yes, I trust this folder". */
  | { kind: 'trust'; yesSelected: boolean }
  | { kind: 'loggedOut' }
  /** Anything else — still starting up. */
  | { kind: 'starting' };

/**
 * What the pane says right now.
 *
 * The login markers are looked for in the bottom 12 lines only, so a pane that
 * redraws an old transcript may quote the phrase higher up. The trust dialog opens with "No, exit"
 * SELECTED, so a bare Enter declines it and the session dies — hence `yesSelected`.
 */
export function readPane(pane: string): PaneState {
  if (pane.includes(MARK_ACTIVE)) {
    return { kind: 'active', url: pane.match(SESSION_URL)?.[0] ?? null };
  }
  const tail = pane
    .split('\n')
    .slice(-12)
    .filter((l) => !LOGIN_WARNING.test(l));
  if (tail.some((l) => MARK_LOGIN.test(l))) return { kind: 'loggedOut' };
  if (pane.includes(MARK_TRUST)) {
    return { kind: 'trust', yesSelected: pane.split('\n').some((l) => TRUST_YES.test(l)) };
  }
  return { kind: 'starting' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYYMMDD-HHMM` in local time — the naming rule for sessions and scratch branches. */
export function stamp(at: Date): string {
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
}

export function seconds(at: Date): string {
  return pad(at.getSeconds());
}

/**
 * A name tmux accepts. tmux forbids `.` and `:` in session names (they are target separators);
 * anything else outside `[A-Za-z0-9_-]` is folded too, so a name can never need quoting.
 */
export function sanitizeSessionName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * The session name to launch under: `name` made tmux-safe, with `-SS` appended if that is taken
 * Null when even that is taken — an existing session is never clobbered.
 * Plain starts pass `<repo>-YYYYMMDD-HHMM`; worktree starts pass the worktree's folder name.
 */
export function pickSessionName(
  name: string,
  at: Date,
  exists: (name: string) => boolean,
): string | null {
  const first = sanitizeSessionName(name);
  if (!exists(first)) return first;
  const second = `${first}-${seconds(at)}`;
  return exists(second) ? null : second;
}

/**
 * The scratch branch and its folder: `scratch-YYYYMMDD-HHMM` (seconds appended if the branch
 * exists), in `<repoShort>-scratch-…`. The branch must not start with a
 * digit — issue tooling commonly finds an issue's branch by `refs/heads/<n>-*`.
 */
export function scratchNames(
  repoShort: string,
  at: Date,
  branchExists: (branch: string) => boolean,
): { branch: string; folder: string } {
  let branch = `scratch-${stamp(at)}`;
  if (branchExists(branch)) branch = `${branch}${seconds(at)}`;
  return { branch, folder: `${repoShort}-${branch}` };
}

/**
 * The shell command tmux runs in the new pane. It reaches `sh -c`, so the one variable part — a
 * stored session id to resume — must be exactly what a session id is (hex and dashes), or null.
 *
 * Resume is `--resume ID` added to the SAME top-level `--remote-control` form, so the trust dialog,
 * the banner and the URL scrape are one code path for both (verified on 2.1.274). NOT
 * `claude remote-control --session-id ID`: that looks the id up on the server, for reattaching to a
 * live Remote Control session, and fails with a network-shaped error for a transcript on this disk.
 */
export function launchCommand(resumeId?: string | null): string | null {
  if (!resumeId) return 'claude --permission-mode auto --remote-control';
  if (!isSessionId(resumeId)) return null;
  return `claude --permission-mode auto --resume ${resumeId} --remote-control`;
}

/** A Claude Code session id: hex and dashes, nothing a shell would read. */
export function isSessionId(id: string): boolean {
  return /^[0-9a-fA-F][0-9a-fA-F-]*$/.test(id);
}
