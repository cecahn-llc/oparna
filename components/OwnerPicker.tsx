import { CircleUser } from 'lucide-react';

import { OptionRow } from '@/components/OptionRow';
import { OwnerSquare } from '@/components/OwnerSquare';
import { SheetSubject } from '@/components/SheetSubject';
import type { SheetItem } from '@/lib/sheet';
import { initialsFor } from '@/lib/owner';
import { setOwner } from '@/app/issues/actions';

/**
 * Frame 6 — the owner picker.
 *
 * The candidate list is everyone the mirror has seen assigned anywhere, not a live
 * repo-collaborator lookup. #10's rabbit holes say why: collaborators come from the repo rather
 * than the board, and most of this portfolio is single-user — building a people-picker for a list
 * of two would be a live API call to populate a menu with one name in it.

 */
export type OwnerPickerProps = {
  item: SheetItem;
  candidates: { login: string; name: string | null; avatar: string | null }[];
  /** Where the list is. Required: an action that can't say where to return to lands on the default view. */
  returnTo: string;
};

export function OwnerPicker({ item, candidates, returnTo }: OwnerPickerProps) {
  const current = item.assignees[0]?.login ?? null;

  return (
    <>
      <SheetSubject repo={item.repo} number={item.number} title={item.title} />

      {candidates.map((candidate) => (
        <form key={candidate.login} action={setOwner.bind(null, item.itemId, candidate.login, returnTo)}>
          <OptionRow
            type="submit"
            label={candidate.login}
            selected={candidate.login === current}
            glyph={
              <OwnerSquare
                owner={{
                  login: candidate.login,
                  initials: initialsFor(candidate.login, candidate.name),
                  avatar: candidate.avatar,
                }}
                size="sheet"
              />
            }
          />
        </form>
      ))}

      <form action={setOwner.bind(null, item.itemId, null, returnTo)}>
        <OptionRow
          type="submit"
          label="Unassigned"
          selected={current === null}
          glyph={<CircleUser size={20} className="text-text-faint" aria-hidden />}
        />
      </form>

    </>
  );
}
