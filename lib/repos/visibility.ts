/**
 * Whether a discovered repo shows up in lists, Remote Start and the repo filter.
 *
 * **The override always wins.** `shown` and `hidden` are the human's call and nothing automatic
 * second-guesses them — a repo hidden on Settings → Repos stays hidden through any number of rescans
 * and restarts, which is the whole promise of the toggle.
 *
 * Otherwise, a repo is worth showing if EITHER signal says it is alive:
 *  - a local commit in the last 60 days — you are working in it
 *  - anything open on GitHub — someone else might be, or there is a PR waiting on you
 *
 * Both are needed. Commits alone would hide a quiet repo with an open bug report; open counts alone
 * would hide a repo you started yesterday and haven't opened anything in. `openCount` is null until
 * the poller (#70) has looked, and null counts as nothing open — so before the first poll the rule
 * is just recency, which errs towards hiding rather than flooding the list on first boot.
 *
 * Pure, so the rule is asserted rather than eyeballed.
 */

export type Visibility = 'auto' | 'shown' | 'hidden';

/** Sixty days, in seconds — the "still working in it" window. */
export const RECENT_WINDOW_S = 60 * 24 * 60 * 60;

export type VisibilityInput = {
  visibility: Visibility;
  /** Unix seconds of the last local commit, or null when unknown. */
  lastCommitAt: number | null;
  openCount: number | null;
};

/** `now` is unix seconds. */
export function isVisible(row: VisibilityInput, now: number): boolean {
  if (row.visibility === 'shown') return true;
  if (row.visibility === 'hidden') return false;
  const recent = row.lastCommitAt !== null && now - row.lastCommitAt <= RECENT_WINDOW_S;
  return recent || (row.openCount ?? 0) > 0;
}
