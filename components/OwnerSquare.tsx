import type { Owner } from '@/lib/design';
import { avatarClassName } from '@/lib/owner';

/**
 * The assignee.
 *
 * **Unassigned draws nothing.** Not a muted glyph, not a placeholder, not reserved width — the slot
 * is simply absent and the meta line ends after the repo name. 91 of 157 items in the live mirror
 * have no assignee, so the outline person glyph this replaced was a repeated blob of noise in the
 * exact column the eye sweeps down, carrying no information on 58% of rows. It was also never
 * designed: it existed only at 22×22 beside stale artwork, and was implemented at 18px as a
 * judgement call. Drawn both ways in Phase 0 (`p0-l`) — nothing won, and a list with three of four
 * rows unassigned did not read as ragged.
 *
 * **Assigned draws the person's face.** A photograph is recognised where two letters have to be
 * read, and for two of the three people in the live mirror those letters are not even initials —
 * they are the first two characters of a username, because GitHub has no display name set. This
 * reverses `design.md`'s "a two-letter square, never an avatar", which is recorded as a departure
 * rather than quietly overwritten.
 *
 * **The picture comes off the mirror, never the network.** The bytes are inlined by the page as a
 * class (see `lib/owner.ts`), one declaration per person however many rows show them, so a cold
 * offline start paints every row complete with nothing appearing or shifting afterwards. That is
 * the whole cost of choosing the face, and it is why the square survives below as a fallback: a
 * person assigned since the last poll has no mirrored bytes yet, and an assigned row must never
 * read as unassigned. Both are the same 18×18 box, so the swap can never move the row.
 */
export type OwnerSquareProps = {
  /** `null` is unassigned, and unassigned renders nothing at all. */
  owner: Owner | null;
  /** 18px in a list row, 20px in the issue sheet. */
  size?: 'row' | 'sheet';
};

export function OwnerSquare({ owner, size = 'row' }: OwnerSquareProps) {
  if (!owner) return null;

  const sheet = size === 'sheet';
  const box = sheet ? 'size-[20px]' : 'size-[18px]';

  if (owner.avatar) {
    return (
      <span
        title={owner.login}
        role="img"
        aria-label={owner.login}
        // Round, so a face is unmistakably a person and not another square chip in a row that
        // already has several. The border keeps a light avatar off the dark background.
        className={`shrink-0 rounded-full border border-border bg-surface bg-cover bg-center ${box} ${avatarClassName(
          owner.login,
        )}`}
      />
    );
  }

  return (
    <span
      title={owner.login}
      className={`flex shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface font-bold tracking-[0.2px] text-text-dim ${
        sheet ? 'size-[20px] text-[10px]' : 'size-[18px] text-[9px]'
      }`}
    >
      {owner.initials}
    </span>
  );
}
