/**
 * Search (#73) — the one place that decides whether a row matches what was typed.
 *
 * Pure, so the server and the client agree by construction: the list pages hand each row's keys to
 * the client `SearchProvider`, which filters with exactly this as you type.
 *
 * The rules:
 *  - case-insensitive, surrounding space ignored; an empty query matches everything
 *  - `#42` matches number 42 exactly, and nothing else
 *  - a bare `42` matches number 42, or any title or repo that contains "42"
 *  - otherwise every whitespace-separated term must appear in the title or the repo name
 *    (`owner/name`, so the short name and the owner both count) — each term in either
 */

/** What a row offers to search. `repo` is `owner/name` where there is one. */
export type SearchKeys = {
  title: string;
  number?: number | null;
  repo?: string | null;
};

/** A row and its nested children, keyed for search — the shape the client filter works over. */
export type SearchRow = SearchKeys & { id: string; children?: SearchRow[] };

export function normalizeQuery(q: string | null | undefined): string {
  return (q ?? '').trim().toLowerCase();
}

export function matchQuery(row: SearchKeys, q: string | null | undefined): boolean {
  const query = normalizeQuery(q);
  if (query === '') return true;

  const byNumber = /^#(\d+)$/.exec(query);
  if (byNumber) return row.number != null && row.number === Number(byNumber[1]);

  if (/^\d+$/.test(query) && row.number != null && row.number === Number(query)) return true;

  const haystack = `${row.title}\n${row.repo ?? ''}`.toLowerCase();
  return query.split(/\s+/).every((term) => haystack.includes(term));
}

/**
 * Which rows stay on screen for a query.
 *
 * A parent stays when it or any child matches, so a matching sub-issue is never shown without the
 * issue it sits under. Under a parent that matched itself every child stays (they are its
 * context); under one kept only for a child, only the matching children do.
 */
export function visibleIds(
  rows: readonly SearchRow[],
  q: string | null | undefined,
): {
  ids: Set<string>;
  /** Top-level rows left — what the list's footer counts. */
  count: number;
} {
  const ids = new Set<string>();
  let count = 0;
  for (const row of rows) {
    const self = matchQuery(row, q);
    const kids = (row.children ?? []).filter((c) => self || matchQuery(c, q));
    if (!self && kids.length === 0) continue;
    ids.add(row.id);
    for (const c of kids) ids.add(c.id);
    count++;
  }
  return { ids, count };
}
