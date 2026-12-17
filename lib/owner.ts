/**
 * The owner, in one place.
 *
 * Three surfaces draw a person — the list row, the issue sheet and the owner picker — and #21's
 * criterion is that they agree. They previously each carried their own copy of `initialsFor`, which
 * is three chances to disagree about who someone is.
 */

/**
 * Two letters for the square.
 *
 * Prefers the display name, because that is what reads as initials: "David Randall" → `DR`. Falls
 * back to the first two letters of the login, which is **not** initials and is the reason #21 was
 * filed — of the three people in the live mirror only one has a display name set, so `cecahn`
 * renders `CE` and identifies nobody.
 *
 * That fallback still exists because the square is still what shows before a person's avatar has
 * been mirrored. It is a placeholder now rather than the answer.
 */
export function initialsFor(login: string, name: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  if (words.length === 1 && words[0].length >= 2) return words[0].slice(0, 2).toUpperCase();

  const cleaned = login.replace(/[^a-zA-Z0-9]/g, '');
  return (cleaned.slice(0, 2) || '??').toUpperCase();
}

/** The class that carries one person's mirrored picture. */
export function avatarClassName(login: string): string {
  return `av-${login.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`;
}

/**
 * One stylesheet declaring each distinct avatar exactly once.
 *
 * **This is why the pictures are inlined rather than fetched.** #21 requires that a cold start with
 * no network paints every row complete, with nothing appearing or shifting afterwards — and any
 * `src` or `url()` pointing at a route is a hole that fills in later, however local it is. Bytes in
 * the first paint are the only version of that promise that holds.
 *
 * Declaring them per row would mean sending the same picture once per row: in the live mirror, 66
 * assigned rows showing three people. Declaring them once per person and referencing by class means
 * three. That difference is what makes inlining affordable at all.
 */
export function avatarStyles(
  owners: readonly ({ login: string; avatar: string | null } | null | undefined)[],
): string {
  const byLogin = new Map<string, string>();
  for (const owner of owners) {
    if (owner?.avatar && !byLogin.has(owner.login)) byLogin.set(owner.login, owner.avatar);
  }

  return [...byLogin]
    .map(([login, uri]) => `.${avatarClassName(login)}{background-image:url("${uri}")}`)
    .join('');
}
