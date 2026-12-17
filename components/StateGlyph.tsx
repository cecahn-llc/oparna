import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  GitMerge,
  type LucideIcon,
} from 'lucide-react';

import type { ItemState } from '@/lib/design';

/**
 * An item's GitHub state as one glyph — open, done, not planned, merged, closed, draft.
 *
 * Replaced the board-status glyph in #71. Shape carries the meaning, not colour alone, so a merged
 * PR (a merge arrow) and a closed-unmerged one (a crossed circle) still read apart without colour.
 */
const ICON: Record<ItemState, LucideIcon> = {
  open: Circle,
  draft: CircleDashed,
  done: CircleCheck,
  not_planned: CircleMinus,
  merged: GitMerge,
  closed: CircleX,
};

const COLOUR: Record<ItemState, string> = {
  open: 'text-st-idle',
  draft: 'text-st-idle',
  done: 'text-st-done',
  not_planned: 'text-st-dropped',
  merged: 'text-st-active',
  closed: 'text-st-dropped',
};

export const STATE_LABEL: Record<ItemState, string> = {
  open: 'Open',
  draft: 'Draft',
  done: 'Done',
  not_planned: 'Not planned',
  merged: 'Merged',
  closed: 'Closed',
};

export function StateGlyph({ state, size = 14 }: { state: ItemState; size?: number }) {
  const Glyph = ICON[state];
  return <Glyph size={size} className={`shrink-0 ${COLOUR[state]}`} aria-label={STATE_LABEL[state]} />;
}
