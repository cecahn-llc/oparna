/**
 * The three tags an item can carry (#72) — and nothing else.
 *
 * - **In progress** is derived, never set: a local branch or worktree named `<n>-…`, or an open PR
 *   that closes the issue (see `lib/inProgress.ts`). A manual flag would go stale the moment work
 *   stopped; the machine already knows.
 * - **Later** and **Discuss** are GitHub labels named exactly `later` and `discuss`, so they are
 *   visible on GitHub and survive the database. They are created in a repo on first use.
 *
 * Three fixed tags on purpose: GitHub labels are free-form and every repo has its own habits, so
 * showing all of them across forty repos would be noise, and a free-form set would rebuild the
 * status field #71 removed.
 *
 * Pure and client-safe — the row, the menu and the filter chips all read it.
 */

export const TAG_KEYS = ['in-progress', 'later', 'discuss'] as const;
export type TagKey = (typeof TAG_KEYS)[number];

/** The tags that are GitHub labels — the only ones a person can set. */
export const LABEL_TAGS = ['later', 'discuss'] as const;
export type LabelTag = (typeof LABEL_TAGS)[number];

export const TAG_NAME: Record<TagKey, string> = {
  'in-progress': 'In progress',
  later: 'Later',
  discuss: 'Discuss',
};

/** The colour a label gets when oparna creates it — GitHub's own palette, quiet for Later. */
export const LABEL_COLOUR: Record<LabelTag, string> = { later: 'c5def5', discuss: 'fbca04' };

export function isTagKey(v: unknown): v is TagKey {
  return typeof v === 'string' && (TAG_KEYS as readonly string[]).includes(v);
}

export function isLabelTag(v: unknown): v is LabelTag {
  return typeof v === 'string' && (LABEL_TAGS as readonly string[]).includes(v);
}

/**
 * Whether a label list carries a tag's label. Case-insensitive, as GitHub's label names are — a
 * repo that already had a `Later` label gets it reused rather than a near-duplicate.
 */
export function hasLabel(labels: readonly string[], tag: LabelTag): boolean {
  return labels.some((l) => l.toLowerCase() === tag);
}

/** A label list with the tag's label added or removed. Other labels are never touched. */
export function withLabel(labels: readonly string[], tag: LabelTag, on: boolean): string[] {
  const rest = labels.filter((l) => l.toLowerCase() !== tag);
  return on ? [...rest, tag] : rest;
}

/** An item's tags, in display order. */
export function tagsFor(labels: readonly string[], inProgress: boolean): TagKey[] {
  const tags: TagKey[] = [];
  if (inProgress) tags.push('in-progress');
  for (const t of LABEL_TAGS) if (hasLabel(labels, t)) tags.push(t);
  return tags;
}

/** `tag=` values → the known tag keys, unknown ones dropped. */
export function parseTags(raw: readonly string[]): TagKey[] {
  return [...new Set(raw.filter(isTagKey))];
}

/** `owner/name#n` — the key In progress is derived and matched on. */
export function itemRef(repo: string, number: number): string {
  return `${repo}#${number}`;
}
