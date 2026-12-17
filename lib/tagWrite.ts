import 'server-only';

import { addLabels, ensureLabel, forgetLabel, removeLabels } from './github/mutations';
import { hasLabel, LABEL_COLOUR, TAG_NAME, withLabel, type LabelTag } from './tags';
import {
  applyLabelsLocally,
  clearFailuresFor,
  labelTargetFor,
  recordFailure,
  writeEach,
} from './writes';

/**
 * Tagging Later / Discuss (#72), in the two halves every write here has: the mirror now, GitHub
 * after the response. Split out of the server action so both halves are tested without Next.
 */

export type TagWrite = { itemId: string; issueNodeId: string; repo: string; previous: string[] };

/**
 * The mirror half: apply the label locally to every item that changes, arming the flip-back guard,
 * and return what GitHub still has to be told. An item that already has (or already lacks) the
 * label is left out, so a bulk tag over a mixed selection writes only what changes; the same item
 * twice is written once.
 */
export async function applyTagLocally(
  itemIds: readonly string[],
  tag: LabelTag,
  on: boolean,
): Promise<TagWrite[]> {
  const ready: TagWrite[] = [];
  const seen = new Set<string>();
  for (const id of itemIds) {
    const target = await labelTargetFor(id);
    if (!target || seen.has(target.issueNodeId)) continue;
    seen.add(target.issueNodeId);
    if (hasLabel(target.previous, tag) === on) continue;
    await applyLabelsLocally(target.issueNodeId, withLabel(target.previous, tag, on));
    ready.push({ itemId: id, ...target });
  }
  return ready;
}

/**
 * The GitHub half, one item at a time (`writeEach` — see there for why sequential). Each makes sure
 * the label exists in that item's repo — created on first use, "already exists" taken as success —
 * then adds or removes it. A refusal puts that item's labels back, disarms the guard and is recorded
 * for the strip; the rest still land.
 */
export async function pushTag(
  ready: readonly TagWrite[],
  tag: LabelTag,
  on: boolean,
): Promise<{ ok: number; failed: number }> {
  const words = on ? `tag it ${TAG_NAME[tag]}` : `remove ${TAG_NAME[tag]}`;
  return writeEach(
    ready,
    async ({ issueNodeId, repo }) => {
      const labelId = await ensureLabel(repo, tag, LABEL_COLOUR[tag]);
      try {
        if (on) await addLabels(issueNodeId, [labelId]);
        else await removeLabels(issueNodeId, [labelId]);
      } catch (err) {
        // The cached id may name a label someone deleted; look it up afresh next time.
        forgetLabel(repo, tag);
        throw err;
      }
    },
    async ({ itemId }) => {
      await clearFailuresFor(itemId, 'label');
    },
    async ({ itemId, issueNodeId, previous }, err) => {
      await applyLabelsLocally(issueNodeId, previous, { rollback: true });
      await recordFailure(itemId, 'label', words, err);
    },
  );
}
