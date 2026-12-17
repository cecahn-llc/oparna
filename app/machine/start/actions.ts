'use server';

import { redirect } from 'next/navigation';

import { startRemoteSession } from '@/lib/machine/launch';
import { recordStart, startTarget } from '@/lib/machine/remoteStartView';

/**
 * Starting a fresh Remote Control session in a discovered repo or an added folder (#85).
 *
 * **oparna launches it itself (#76)** — `lib/machine/launch.ts`.
 *
 * **One start per repo at a time, per process.** The button disables itself while pending, but a
 * second tab or a second phone has its own button. A double start here is not cosmetic: it is two
 * sessions and, with the box ticked, two scratch worktrees. oparna is one process under launchd, so
 * a module-level set is the right scope.
 */
const inFlight = new Set<string>();

const BACK = '/machine/start';

function to(params: Record<string, string>): string {
  return `${BACK}?${new URLSearchParams(params).toString()}`;
}

export async function startSession(repo: string, formData: FormData): Promise<void> {
  let destination: string;

  // Re-resolved against the live list rather than trusted from the form: the key is the only thing
  // that reaches the launcher, and only a repo or folder listed here right now may.
  const target = await startTarget(repo);
  // A folder starts in place only (#85) — its row has no box, and a crafted post doesn't get one.
  const worktree = formData.get('worktree') === 'on' && target?.row.kind !== 'folder';

  if (!target) destination = to({ problem: `Not started — ${String(repo).slice(0, 100)} is not listed here.` });
  else if (inFlight.has(target.row.repo))
    destination = to({ problem: `${target.row.name} is already starting — wait for that one to come back.` });
  else {
    const { row, home } = target;
    inFlight.add(row.repo);
    try {
      const at = new Date();
      const r = await startRemoteSession({ row, home, worktree, at });
      if (r.ok) {
        await recordStart({ repo: row.repo, at, worktree, session: r.session, url: r.url });
        destination = startedBanner(row.name, r.branch, worktree);
      } else {
        destination = to({ problem: r.problem });
      }
    } finally {
      inFlight.delete(row.repo);
    }
  }

  // Outside the try: `redirect` works by throwing, and catching it would swallow the navigation.
  redirect(destination);
}

/**
 * Where a successful start lands: the list, with an inline "session up" banner (#61). No link —
 * the session shows up in the Claude app and under Machine › Running on its own.
 */
function startedBanner(name: string, branch: string | null, worktree: boolean): string {
  const params: Record<string, string> = { started: name };
  if (branch) params.branch = branch;
  if (worktree) params.wt = '1';
  return to(params);
}
