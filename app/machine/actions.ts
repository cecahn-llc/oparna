'use server';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { revalidatePath } from 'next/cache';

import { isRunning } from '@/lib/machine/introspect';
import { machineView } from '@/lib/machine/lanes';

const run = promisify(execFile);

/**
 * Stopping and reaping, the only two things this plane does to the machine.
 *
 * **It observes and stops; it never starts or restarts anything.** That is #42's stated no-go and it
 * is what keeps this a cockpit rather than a process supervisor. Starting work is #43's subject, on
 * its own surface, deliberately.
 *
 * **SIGTERM only.** SIGKILL is never sent automatically — not after a timeout, not as an escalation.
 * A stuck shutdown is a thing to look at, and turning it into data loss without asking is the one
 * outcome nobody would have chosen.
 *
 * A failed stop is visible rather than assumed, which is #42's requirement — the signal is followed
 * by a wait for the process to actually exit, so a row that is still there after the tap is one that
 * genuinely did not die. See `terminate` for why that is preferred to the literal `stopping…` label
 * the issue sketches.
 */

/** Everything is addressed by lane path, then re-resolved here. See `stopLane`. */
async function laneAt(path: string) {
  const view = await machineView();
  for (const repo of view.repos) {
    const lane = repo.lanes.find((l) => l.path === path);
    if (lane) return lane;
  }
  return null;
}

/** How long a SIGTERM is given to take effect before the screen re-renders anyway. */
const EXIT_GRACE_MS = 3000;

/**
 * SIGTERM, then wait for it to actually take.
 *
 * **The wait is the honest part.** `process.kill` returns the instant the signal is queued, so
 * revalidating straight after would re-render from a machine where the process is still very much
 * alive — the row comes back unchanged and the tap reads as having done nothing. Waiting for the
 * process to disappear means the common case renders the truth: it is gone, and the row is gone
 * with it.
 *
 * When it does NOT exit in time the row simply stays, which is the intended outcome — #42 asks that
 * a failed stop be visible rather than assumed, and a row that is still there is exactly that. It is
 * not the literal `stopping…` label the issue sketches; that needs a client-side state machine, and
 * it buys a word over a truthful row.
 *
 * **No SIGKILL, ever, and not after this timeout either.** Escalating automatically turns a stuck
 * shutdown into data loss without asking, which is the one outcome nobody would have chosen.
 */
async function terminate(pid: number): Promise<void> {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Already gone between reading the list and acting on it — common on a machine this busy, and
    // not a failure: the desired state was reached by someone else.
    return;
  }

  const deadline = Date.now() + EXIT_GRACE_MS;
  while (Date.now() < deadline) {
    if (!isRunning(pid)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
}

/**
 * Stop everything in a lane: the Claude session first, then its dev servers.
 *
 * **The order is the whole point.** A session is the root of the tree — its MCP servers, and any
 * Chrome they spawned, die with it. Killing the server first leaves the session alive and holding
 * orphans, which is how you manufacture exactly the mess this screen exists to clear.
 *
 * The lane is **re-resolved from the live machine** rather than trusted from the form. A pid from a
 * page rendered thirty seconds ago may belong to something else entirely by now, and signalling a
 * recycled pid is the one mistake here that cannot be undone.
 */
export async function stopLane(path: string): Promise<void> {
  const lane = await laneAt(path);
  if (!lane) return;

  for (const session of lane.sessions) await terminate(session.pid);
  for (const server of lane.servers) await terminate(server.pid);

  revalidatePath('/machine');
}

/** Stop one dev server, leaving the lane's session alone. */
export async function stopServer(path: string, pid: number): Promise<void> {
  const lane = await laneAt(path);
  // Only a pid this lane currently owns. Re-resolving is what stops a stale form from signalling
  // whatever happens to hold that pid now.
  if (!lane?.servers.some((s) => s.pid === pid)) return;

  await terminate(pid);
  revalidatePath('/machine');
}

/**
 * Remove a worktree and delete its branch.
 *
 * **Re-checks every guard against the live machine, and re-checks the pull request against GitHub.**
 * The page's own reap state comes from the mirror, which only covers PRs that reached a connected
 * board and can be minutes stale; acting on it would mean deleting a branch on the strength of a
 * cached answer. `gh` is asked at the moment of acting, and a failure to reach it refuses rather
 * than assumes.
 *
 * Never `--force`. If git objects, that objection is the answer.
 */
export async function reapLane(path: string): Promise<void> {
  const lane = await laneAt(path);
  if (!lane || lane.reapBlockedBy !== null) return;
  if (!lane.branch) return;

  // The live check the mirror cannot give. `--state all` because a merged PR is not an open one.
  try {
    const { stdout } = await run(
      'gh',
      [
        'pr',
        'list',
        '--head',
        lane.branch,
        '--state',
        'all',
        '--json',
        'state',
        '--limit',
        '1',
      ],
      { cwd: lane.repoRoot, timeout: 8000 },
    );
    const parsed: unknown = JSON.parse(stdout);
    const state = Array.isArray(parsed) && parsed[0] ? String((parsed[0] as { state?: string }).state) : null;
    if (state !== 'MERGED') return;
  } catch {
    // Could not ask. Refuse — the failure mode of guessing here is a deleted branch.
    return;
  }

  try {
    await run('git', ['-C', lane.repoRoot, 'worktree', 'remove', lane.path], { timeout: 20000 });
    await run('git', ['-C', lane.repoRoot, 'branch', '-d', lane.branch], { timeout: 20000 });
  } catch {
    // git refused, and its refusal is the guard working. Nothing to report beyond the row, which
    // re-renders from the live machine and will still show the lane.
  }

  revalidatePath('/machine');
}
