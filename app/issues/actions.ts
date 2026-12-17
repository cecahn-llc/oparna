'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';

import { db } from '@/db';
import { repoPollState } from '@/db/schema';
import { closeIssue, reopenIssue, setAssignees } from '@/lib/github/mutations';
import {
  captureIssue,
  captureTargets,
  resolveCaptureTarget,
  type CaptureResult,
} from '@/lib/capture';
import { BULK_LIMIT } from '@/lib/bulk';
import { reconcileAll } from '@/lib/poll';
import { applyTagLocally, pushTag } from '@/lib/tagWrite';
import { isLabelTag, type LabelTag } from '@/lib/tags';
import {
  applyAssigneesLocally,
  applyStateLocally,
  assigneesFor,
  clearAllFailures,
  clearFailuresFor,
  issueNodeIdFor,
  issueStateTargetFor,
  recordFailure,
  rollbackStateLocally,
  writeEach,
  type IssueState,
} from '@/lib/writes';

/**
 * Look again, now.
 *
 * Clears every recorded failure first so a repo that recovers stops claiming to be broken, then
 * runs a full pass over every polled repo.
 *
 * **It reconciles rather than doing a cheap incremental**, because this is the one moment somebody
 * has explicitly chosen correctness over cost. And it runs through `reconcileAll`, which — unlike
 * the per-page-load refresh — has no debounce: asking twice in quick succession is honoured both
 * times, since debouncing a person who just tapped refresh tells them they were ignored.
 *
 * **Nothing about the automatic behaviour changes.** The background cadence, the backoff, the idle
 * drop and the render-then-refresh ordering are all untouched; this is a manual override, not a
 * replacement for the automation, and no render waits on it. It does not carry the avatar pass
 * either — that runs only where nobody is waiting, so this action cannot be held open by a picture.
 *
 * **It states no failure of its own.** If the pass fails, the repos record it, the freshness stamp
 * goes stale exactly as it already does, and the existing failed-poll band appears and says so. That
 * is why the control is a plain button rather than a second warning treatment — the failure
 * reporting this needs already exists.
 *
 */
export async function refreshNow(): Promise<void> {
  await db.update(repoPollState).set({ lastError: null });
  await reconcileAll();
  // Both tabs: one pass reads issues and PRs together.
  revalidatePath('/issues');
  revalidatePath('/prs');
}

/**
 * Retry after a failed poll.
 *
 * The same act as `refreshNow`, reached from the other door. Before #28 this was the *only* door:
 * forcing a full pass was reachable from inside the failure band and nowhere else, so a healthy app
 * offered no way to say "look again" — which is the gap #28 exists to close. Kept as its own name
 * because "retry" is what the band's button means; kept as a delegation because they are one act
 * and two implementations would drift.
 */
export async function retryPoll(): Promise<void> {
  await refreshNow();
}

/** Dismiss the write-failure strip. The value was already rolled back; this clears the notice. */
export async function dismissWriteFailures(): Promise<void> {
  await clearAllFailures();
  revalidatePath('/issues');
}

/**
 * **`returnTo` is required on every action that ends by sending you back to the list.**
 *
 * These actions used to finish with `redirect('/issues')`, the bare route — so every write silently
 * threw away the list's position (then the view; now the tab and repo filter). Nothing failed; you
 * just ended up somewhere else.
 *
 * It is a required parameter rather than one defaulting to the list, because a default would let a
 * new call site reintroduce exactly this bug by leaving it out — and leaving it out is the easy
 * thing to do and looks correct in isolation. Required means the build refuses. The caller has the
 * value already: the page computes its own position once and hands it to each sheet, so no call
 * site has to reconstruct it. Build it with `listHref`; never write a list path by hand.
 */

/* ─────────────────────────────────────  owner  ───────────────────────────────────── */

/**
 * Set or clear the assignee.
 *
 * Assignees hang off the **issue**, so this writes `issue_assignees` for that node id.
 */
export async function setOwner(
  itemId: string,
  login: string | null,
  returnTo: string,
): Promise<void> {
  // Assignees hang off the issue (#70): one `issue_assignees` list, whichever row asked.
  const issueNodeId = await issueNodeIdFor(itemId);
  if (!issueNodeId) return;

  const current = await assigneesFor(issueNodeId);
  // Reuse the URL if this person is already known on the item, so an assign/unassign round trip
  // doesn't blank it. A genuinely new assignee has none until the next poll brings one.
  const known = current.find((a) => a.login === login);
  const next = login ? [{ login, name: known?.name ?? null, avatarUrl: known?.avatarUrl ?? null }] : [];

  // Picking who it already has — or Unassigned on an unassigned issue — changes nothing, so nothing
  // is written: a local write GitHub never answers would hold the flip-back guard for no reason.
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((l) => b.includes(l));
  if (same(current.map((a) => a.login), next.map((a) => a.login))) return;

  await applyAssigneesLocally(issueNodeId, next);
  revalidatePath('/issues');

  after(async () => {
    try {
      await setAssignees(
        issueNodeId,
        current.map((a) => a.login),
        next.map((a) => a.login),
      );
      await clearFailuresFor(itemId, 'owner');
    } catch (err) {
      await applyAssigneesLocally(issueNodeId, current, { rollback: true });
      await recordFailure(itemId, 'owner', login, err);
      revalidatePath('/issues');
    }
  });

  redirect(returnTo);
}

/* ──────────────────────────────────  open / closed  ────────────────────────────────── */

/** What the row menu can ask for: close as done, close as won't-do, or reopen. */
export type IssueStateChoice = 'COMPLETED' | 'NOT_PLANNED' | 'OPEN';

/** The words the write-failure strip quotes back, so it says "close as not planned", not an enum. */
const STATE_WORDS: Record<IssueStateChoice, string> = {
  COMPLETED: 'closed as done',
  NOT_PLANNED: 'closed as not planned',
  OPEN: 'open',
};

/**
 * Close an issue as done or not planned, or reopen it.
 *
 * Same shape as `setOwner`, because it is the same kind of write: it belongs to the **issue**, not
 * anything else, so every row for it changes at once — and they do, for free, since they
 * all read the one `issues` row this updates. Mirror first, return, tell GitHub afterwards; a
 * refusal puts the previous state back and is written down for the strip.
 *
 * A PR has no target and the tap does nothing. The menu never offers it either; this is
 * the guard behind the menu, for a stale form.
 */
export async function setIssueState(
  itemId: string,
  next: IssueStateChoice,
  returnTo: string,
): Promise<void> {
  // A batch of one through the same path as the bulk bar — see `writeIssueState`.
  await writeIssueState([itemId], next);
  redirect(returnTo);
}

/* ──────────────────────────────────────  bulk  ────────────────────────────────────── */

/**
 * Close many issues at once, as done or as not planned — the bulk bar's "Close" (#58).
 */
export async function setIssueStateMany(
  itemIds: string[],
  next: Exclude<IssueStateChoice, 'OPEN'>,
  returnTo: string,
): Promise<void> {
  // A server action's arguments come from the client: the type says close-only, the check makes it
  // so. A stale or crafted call cannot reopen in bulk, or write a reason GitHub has never heard of.
  if (next !== 'COMPLETED' && next !== 'NOT_PLANNED') redirect(returnTo);
  await writeIssueState(bulkIds(itemIds), next);
  redirect(returnTo);
}

/** A bulk action's ids, checked rather than trusted: strings only, each once, at most the cap. */
function bulkIds(itemIds: unknown): string[] {
  if (!Array.isArray(itemIds)) return [];
  const ids = itemIds.filter((id): id is string => typeof id === 'string');
  return [...new Set(ids)].slice(0, BULK_LIMIT);
}

/**
 * Close (as done or not planned) or reopen, for one item or many — the only implementation of it.
 *
 * State belongs to the **issue**, so every row for it changes at once:
 * they all read the one `issues` row this updates. Mirror first, one
 * render, GitHub one by one afterwards, each success re-applied and each refusal rolled back and
 * recorded on its own.
 *
 * - **PRs** have no target and are skipped; the menu never offers them and the bar
 *   counts them out, so this is the guard behind both for a stale form.
 * - **An issue already in the asked-for state is left alone.** Closing a closed issue again would
 *   overwrite its reason — turning not-planned into done — which is why the row menu offers only
 *   Reopen there, and the bulk bar counts it out.
 * - **The same id twice is written once**, its outcome recorded against each occurrence.
 */
async function writeIssueState(itemIds: string[], next: IssueStateChoice): Promise<void> {
  const wanted: IssueState =
    next === 'OPEN' ? { state: 'OPEN', stateReason: null } : { state: 'CLOSED', stateReason: next };

  type Ready = { itemIds: string[]; issueNodeId: string; previous: IssueState };
  const byIssue = new Map<string, Ready>();
  for (const id of itemIds) {
    const target = await issueStateTargetFor(id);
    if (!target) continue;
    const already = byIssue.get(target.issueNodeId);
    if (already) {
      already.itemIds.push(id);
      continue;
    }
    if (target.previous.state === wanted.state) continue;
    await applyStateLocally(target.issueNodeId, wanted);
    byIssue.set(target.issueNodeId, { itemIds: [id], ...target });
  }
  const ready = [...byIssue.values()];
  revalidatePath('/issues');

  after(async () => {
    await writeEach(
      ready,
      ({ issueNodeId }) =>
        next === 'OPEN' ? reopenIssue(issueNodeId) : closeIssue(issueNodeId, next),
      // Success changes nothing locally: the state was written before the request, and that write
      // armed the guard with a time GitHub's `updatedAt` can only meet or pass. Re-arming it now,
      // after GitHub answered, would outlive the write and make every poll skip the row.
      async ({ itemIds: forItems }) => {
        for (const itemId of forItems) await clearFailuresFor(itemId, 'state');
      },
      async ({ itemIds: forItems, issueNodeId, previous }, err) => {
        await rollbackStateLocally(issueNodeId, previous);
        for (const itemId of forItems) {
          await recordFailure(itemId, 'state', STATE_WORDS[next], err);
        }
      },
    );
    if (ready.length > 0) revalidatePath('/issues');
  });
}

/* ──────────────────────────────────────  tags (#72)  ────────────────────────────────────── */

/**
 * Tag or untag one item Later or Discuss — the row menu's and the sheet's toggle.
 *
 * In progress is not settable: it is derived from the machine and from open PRs, and the type and
 * the check both refuse it.
 */
export async function setTag(
  itemId: string,
  tag: LabelTag,
  on: boolean,
  returnTo: string,
): Promise<void> {
  if (isLabelTag(tag)) await writeTag([itemId], tag, on === true);
  redirect(returnTo);
}

/** Tag many items at once — the bulk bar's Tag. Apply only: untagging in bulk is not offered. */
export async function setTagMany(itemIds: string[], tag: LabelTag, returnTo: string): Promise<void> {
  if (isLabelTag(tag)) await writeTag(bulkIds(itemIds), tag, true);
  redirect(returnTo);
}

/**
 * Add or remove a tag's label, for one item or many — the only implementation of it.
 *
 * Same shape as `writeIssueState`: the mirror first (so the row shows the tag on the very next
 * render), then GitHub one item at a time after the response — see `lib/tagWrite.ts`.
 */
async function writeTag(itemIds: string[], tag: LabelTag, on: boolean): Promise<void> {
  const ready = await applyTagLocally(itemIds, tag, on);
  revalidatePath('/issues');
  revalidatePath('/prs');

  after(async () => {
    await pushTag(ready, tag, on);
    if (ready.length > 0) {
      revalidatePath('/issues');
      revalidatePath('/prs');
    }
  });
}

/* ─────────────────────────────────────  capture  ───────────────────────────────────── */

/**
 * File a new issue into a repo.
 *
 * Takes the target's **key** rather than the target: a client component must not be trusted to name
 * any repo it likes, so the key is re-resolved here against the visible repos and an unknown one
 * means nothing is written.
 *
 * Returns the result instead of redirecting — the sheet closes on success and says what went wrong
 * otherwise.
 */
export async function captureNewIssue(input: {
  key: string;
  title: string;
  body: string;
}): Promise<CaptureResult> {
  const target = resolveCaptureTarget(input?.key, await captureTargets());
  if (!target) return { issue: { ok: false, error: 'that repo is not one oparna shows' } };

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title === '') return { issue: { ok: false, error: 'an issue needs a title' } };

  const result = await captureIssue({
    target,
    title,
    body: typeof input.body === 'string' ? input.body : '',
  });

  revalidatePath('/issues');
  return result;
}
