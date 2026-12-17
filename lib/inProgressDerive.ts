import { itemRef } from './tags';

/**
 * The In progress rule (#72), pure — `lib/inProgress.ts` gathers the inputs.
 *
 * An item is in progress when any of these holds:
 *
 *  - **a local branch or worktree** in its repo is named `<n>-…` — the branch convention every
 *    pipeline command writes (`79-repos-not-boards` → `#79`);
 *  - **an open PR closes it** (`closingIssuesReferences`, stored as `owner/name#n`) — which can name
 *    an issue in another repo, and that is kept;
 *  - **an open PR's head branch** is named `<n>-…`, in the PR's own repo — a PR whose body forgot
 *    the `Closes` line still counts.
 *
 * And a PR is itself in progress when its head branch is checked out locally: you are working on it.
 *
 * A worktree removed and no PR open, and the item drops out on the next snapshot — nothing to undo.
 */

export type LocalRepo = { repo: string; branches: readonly string[] };

export type OpenPr = {
  repo: string;
  number: number | null;
  headRefName: string | null;
  closingRefs: readonly string[];
};

const BRANCH_ISSUE = /^(\d+)-/;

/** `9-soft-costs` → 9; anything else → null. */
export function branchIssueNumber(branch: string | null | undefined): number | null {
  if (!branch) return null;
  const m = BRANCH_ISSUE.exec(branch);
  return m ? Number(m[1]) : null;
}

export function deriveInProgress(input: {
  local: readonly LocalRepo[];
  openPrs: readonly OpenPr[];
}): Set<string> {
  const out = new Set<string>();
  const branchesOf = new Map<string, Set<string>>();

  for (const { repo, branches } of input.local) {
    branchesOf.set(repo, new Set(branches));
    for (const b of branches) {
      const n = branchIssueNumber(b);
      if (n !== null) out.add(itemRef(repo, n));
    }
  }

  for (const pr of input.openPrs) {
    if (!pr.repo) continue;
    for (const ref of pr.closingRefs) out.add(ref);
    const n = branchIssueNumber(pr.headRefName);
    if (n !== null) out.add(itemRef(pr.repo, n));
    if (pr.number !== null && pr.headRefName && branchesOf.get(pr.repo)?.has(pr.headRefName)) {
      out.add(itemRef(pr.repo, pr.number));
    }
  }
  return out;
}

/** `git for-each-ref --format=%(refname:short) refs/heads` → branch names. */
export function parseForEachRef(stdout: string): string[] {
  return stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** `git worktree list --porcelain` → the branch each worktree has checked out (detached ones skipped). */
export function parseWorktreeBranches(stdout: string): string[] {
  const out: string[] = [];
  for (const line of stdout.split('\n')) {
    const m = /^branch refs\/heads\/(.+)$/.exec(line.trim());
    if (m) out.push(m[1]);
  }
  return out;
}
