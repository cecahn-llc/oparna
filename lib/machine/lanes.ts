import 'server-only';

import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { issues, repos } from '@/db/schema';
import { machineUrl } from '@/lib/urls';
import {
  listListeners,
  listSessions,
  repoInfoFor,
  tmuxSessionsByPid,
  type Session,
} from './introspect';

/**
 * The lane model.
 *
 * **A lane is a CHECKOUT, not a process, a port or a repo.** It is the one place a session, a dev
 * server, a branch and an issue all meet: they are colocated because they are the same piece of
 * work, and nothing else in the system knows that. A repo cannot be the row — several worktrees of
 * one repo are separate work. A process cannot be the row — a lane routinely has a session and a
 * server, and stopping it means stopping both in order.
 *
 * **Grouped by `git --git-common-dir`, not by path prefix.** That resolves any worktree back to its
 * canonical repo, wherever it lives: worktree paths are siblings of the checkout rather than nested
 * under it, so a prefix match would miss them.
 */

export type LaneServer = {
  pid: number;
  command: string;
  /** The port the link uses. See `primaryPort`. */
  port: number;
  /** Every port this process holds, so a row can say "and 2 more". */
  ports: number[];
  /** Always built from DEV_BASE_URL. A `localhost` link is dead from the phone this is read on. */
  url: string;
  /**
   * This process is the one serving the page you are reading.
   *
   * oparna runs from a repo like everything else, so it appears in its own lane beside the session
   * working on it — and "stop this lane" would therefore kill the app mid-tap. Not a hypothetical:
   * the oparna lane holds the launchd process AND a Claude session, and stopping it takes the screen
   * with it. Marked so the UI can refuse rather than let the cockpit switch itself off.
   */
  isSelf: boolean;
};

export type Lane = {
  /** The checkout directory. The lane's identity. */
  path: string;
  repoRoot: string;
  repoName: string;
  branch: string | null;
  /** Parsed from a `{number}-{slug}` branch, which is the convention every pipeline command uses. */
  issueNumber: number | null;
  isWorktree: boolean;
  dirty: boolean;
  unpushed: number;
  /**
   * The directory is gone — a worktree removed while a session still points at it.
   *
   * Shown rather than filtered. A quarter of stored sessions are in this state, and a lane that
   * vanishes from the list is a lane you cannot stop.
   */
  stranded: boolean;
  sessions: Session[];
  servers: LaneServer[];
  /** From the mirror, when the PR is in a polled repo. Null means unknown, not absent. */
  pr: { number: number; state: string } | null;
  /** Why this lane cannot be reaped, or null when it can. */
  reapBlockedBy: string | null;
  /** Why this lane cannot be stopped wholesale, or null when it can. */
  stopBlockedBy: string | null;
};

export type RepoGroup = { root: string; name: string; lanes: Lane[] };

export type MachineView = {
  repos: RepoGroup[];
  /**
   * Listeners that are not in a repo — ControlCenter, rapportd, the VS Code server, Pylance.
   *
   * Listed rather than hidden, because "what is this machine doing" is the question, and a port you
   * cannot account for is exactly what sends you hunting. **Never killable**: they are shown with no
   * stop action at all rather than one that refuses.
   */
  system: { pid: number; command: string; ports: number[] }[];
  /** Anything that could not be read, named rather than rendered as emptiness. */
  errors: string[];
};

/**
 * Which port a lane's link uses.
 *
 * One process routinely holds several — a wrangler dev server on this machine holds 58147, 58151
 * and 64586 — so one has to be chosen or the row draws three links, two of them dead.
 *
 * **The lowest wins, preferring anything below 32768.** #42's sketch said to demote ephemerals above
 * 32768, which is right in spirit and wrong as an absolute: measured here, that server's ports are
 * *all* above it, so the rule as written would have left no primary at all. Preferring the
 * non-ephemeral range and falling back to the lowest keeps the intent and survives the real data.
 */
export function primaryPort(ports: number[]): number {
  const sorted = [...ports].sort((a, b) => a - b);
  return sorted.find((p) => p < 32768) ?? sorted[0];
}

/** `9-soft-costs-budget-section` → 9. The branch convention every pipeline command writes. */
export function issueNumberFrom(branch: string | null): number | null {
  if (!branch) return null;
  const m = /^(\d+)-/.exec(branch);
  return m ? Number(m[1]) : null;
}

/**
 * Why a lane cannot be reaped, or null when it can.
 *
 * Reap removes a worktree and deletes its branch, so every guard here is about work that exists
 * nowhere else. **The refusals name which condition failed** rather than hiding the control: a
 * greyed-out button that will not say why is the thing that sends you to the terminal.
 *
 * A null or unknown PR state REFUSES. The alternative — treating "we could not tell" as "merged" —
 * is the one failure mode that loses work, and the mirror only covers PRs in polled repos.
 */
export function reapBlockedReason(lane: Omit<Lane, 'reapBlockedBy'>): string | null {
  if (!lane.isWorktree) return 'this is the repo’s primary checkout, not a worktree';
  if (lane.stranded) return null;
  if (lane.dirty) return 'uncommitted changes';
  if (lane.unpushed > 0) {
    return `${lane.unpushed} unpushed commit${lane.unpushed === 1 ? '' : 's'}`;
  }
  if (!lane.branch) return 'no branch — nothing to check against';
  if (!lane.pr) return 'no pull request found for this branch';
  if (lane.pr.state !== 'MERGED') return `its pull request is ${lane.pr.state.toLowerCase()}`;
  if (lane.sessions.length > 0) return 'a Claude session is still running here';
  return null;
}

/**
 * A lane's PR: the mirrored PR from the lane's own repo with the lane's branch, or undefined.
 *
 * Keyed on (repo, branch), never branch alone — `70-mirror` in one repo says nothing about
 * `70-mirror` in another, and matching across them offered Reap on a lane whose own PR was open
 * because some other repo's same-named branch had merged. The lane's repo is found by its main
 * checkout (`repos.path`); a lane whose checkout no discovered repo owns gets no PR — unknown,
 * which Reap refuses. Pure, so the matching is asserted.
 */
export function prLookup(
  prRows: { repo: string | null; headRefName: string | null; number: number | null; state: string | null }[],
  repoRows: { repo: string; path: string }[],
): (root: string, branch: string) => (typeof prRows)[number] | undefined {
  const repoByPath = new Map(repoRows.map((r) => [r.path, r.repo.toLowerCase()]));
  const byKey = new Map<string, (typeof prRows)[number]>();
  for (const r of prRows) {
    if (!r.repo || !r.headRefName) continue;
    const key = `${r.repo.toLowerCase()}\u0000${r.headRefName}`;
    // A branch reused after a merge has two PRs; the open one is the one that guards the work.
    if (byKey.get(key)?.state === 'OPEN') continue;
    byKey.set(key, r);
  }
  return (root, branch) => {
    const repo = repoByPath.get(root);
    return repo ? byKey.get(`${repo}\u0000${branch}`) : undefined;
  };
}

function shortName(root: string): string {
  return root.split('/').filter(Boolean).pop() ?? root;
}

/**
 * Everything running on this machine, arranged into lanes. Read live; never mirrored.
 *
 * `requestHost` is the host the browser came in on — the fallback for dev-server links when
 * `DEV_BASE_URL` is unset (`lib/urls.ts`).
 */
export async function machineView(requestHost?: string | null): Promise<MachineView> {
  const [{ listeners, error: lsofError }, { sessions, error: claudeError }] = await Promise.all([
    listListeners(),
    listSessions(),
  ]);
  // Which tmux session holds each Claude process (#62) — two commands for the whole roster, started
  // now so they run alongside the repo resolution below rather than after it.
  const tmuxPending = tmuxSessionsByPid(sessions.map((s) => s.pid));

  const errors: string[] = [];
  if (lsofError) errors.push(`could not read the process table: ${lsofError}`);
  if (claudeError) errors.push(`could not read the Claude session roster: ${claudeError}`);

  // Every directory either source mentions, resolved ONCE. Sessions and servers in the same
  // checkout must land in the same lane, which only holds if both went through the same resolver.
  const dirs = new Set<string>();
  for (const l of listeners) if (l.cwd) dirs.add(l.cwd);
  for (const s of sessions) dirs.add(s.cwd);

  const repoOf = new Map<string, Awaited<ReturnType<typeof repoInfoFor>>>();
  await Promise.all(
    [...dirs].map(async (d) => {
      // A directory that no longer exists cannot be asked about; it becomes a stranded lane below.
      repoOf.set(d, existsSync(d) ? await repoInfoFor(d) : null);
    }),
  );

  const [prRows, repoRows] = await Promise.all([
    db.select().from(issues).where(eq(issues.kind, 'PullRequest')),
    db.select({ repo: repos.repo, path: repos.path }).from(repos),
  ]);
  const prFor = prLookup(prRows, repoRows);

  const lanes = new Map<string, Lane>();
  const system: MachineView['system'] = [];

  const laneFor = (key: string, info: NonNullable<Awaited<ReturnType<typeof repoInfoFor>>> | null, dir: string) => {
    const existing = lanes.get(key);
    if (existing) return existing;

    const branch = info?.branch ?? null;
    const pr = branch && info ? prFor(info.root, branch) : undefined;
    const lane: Lane = {
      path: info?.path ?? dir,
      repoRoot: info?.root ?? dir,
      repoName: shortName(info?.root ?? dir),
      branch,
      issueNumber: issueNumberFrom(branch),
      isWorktree: info?.isWorktree ?? false,
      dirty: info?.dirty ?? false,
      unpushed: info?.unpushed ?? 0,
      stranded: info === null,
      sessions: [],
      servers: [],
      pr: pr && pr.number !== null ? { number: pr.number, state: pr.state ?? 'UNKNOWN' } : null,
      reapBlockedBy: null,
      stopBlockedBy: null,
    };
    lanes.set(key, lane);
    return lane;
  };

  for (const l of listeners) {
    const info = l.cwd ? repoOf.get(l.cwd) : null;
    // Not in a repo: system. This is the dev-server classifier, and it needs no list of names —
    // measured against every listener here, it separates ControlCenter, rapportd, Pen, Pylance and
    // the VS Code server from every real dev server.
    if (!l.cwd || !info) {
      system.push({ pid: l.pid, command: l.command, ports: l.ports });
      continue;
    }
    const lane = laneFor(info.path, info, l.cwd);
    const port = primaryPort(l.ports);
    lane.servers.push({
      pid: l.pid,
      command: l.command,
      port,
      ports: l.ports,
      url: machineUrl(port, '', requestHost),
      isSelf: l.pid === process.pid,
    });
  }

  const tmuxOf = await tmuxPending;

  for (const s of sessions) {
    s.tmux = tmuxOf.get(s.pid) ?? null;
    const info = repoOf.get(s.cwd) ?? null;
    // Keyed on the resolved checkout when there is one, and on the raw cwd when there is not — so a
    // session whose worktree was removed gets its own stranded lane rather than being dropped.
    laneFor(info?.path ?? s.cwd, info, s.cwd).sessions.push(s);
  }

  for (const lane of lanes.values()) {
    lane.reapBlockedBy = reapBlockedReason(lane);
    // A cockpit that can switch itself off is a cockpit you only get to use once.
    lane.stopBlockedBy = lane.servers.some((s) => s.isSelf)
      ? 'oparna itself is running here'
      : lane.sessions.length === 0 && lane.servers.length === 0
        ? 'nothing is running here'
        : null;
    lane.sessions.sort((a, b) => a.startedAt - b.startedAt);
    lane.servers.sort((a, b) => a.port - b.port);
  }

  const byRepo = new Map<string, RepoGroup>();
  for (const lane of [...lanes.values()].sort((a, b) => a.path.localeCompare(b.path))) {
    const group = byRepo.get(lane.repoRoot) ?? {
      root: lane.repoRoot,
      name: lane.repoName,
      lanes: [],
    };
    group.lanes.push(lane);
    byRepo.set(lane.repoRoot, group);
  }

  return {
    repos: [...byRepo.values()].sort((a, b) => a.name.localeCompare(b.name)),
    system: system.sort((a, b) => a.command.localeCompare(b.command)),
    errors,
  };
}
