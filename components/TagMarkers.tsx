import { Clock, GitBranch, MessageCircle, type LucideIcon } from 'lucide-react';

import { TAG_NAME, type TagKey } from '@/lib/tags';

/**
 * An item's tags as small markers (#72) — the row's and the sheet's.
 *
 * **Told apart by glyph and word, not colour.** Colour on a row identifies the repo, and teal is
 * interaction (`globals.css`); a fourth meaning for either would muddy both. So each marker is the
 * label chip the sheet already draws, with its own icon — a branch for In progress (what derives
 * it), a clock for Later, a speech bubble for Discuss. In progress reads one step brighter, since
 * it is the one that says something is happening right now.
 */
const ICON: Record<TagKey, LucideIcon> = {
  'in-progress': GitBranch,
  later: Clock,
  discuss: MessageCircle,
};

export function TagMarkers({ tags, size = 'row' }: { tags: readonly TagKey[]; size?: 'row' | 'sheet' }) {
  if (tags.length === 0) return null;
  const text = size === 'row' ? 'text-[10px]' : 'text-[11px]';
  return (
    <span className="flex flex-wrap items-center gap-[5px]">
      {tags.map((tag) => {
        const Icon = ICON[tag];
        return (
          <span
            key={tag}
            data-tag={tag}
            className={`inline-flex items-center gap-[3px] rounded-[10px] border border-border-strong px-[6px] py-[1px] font-medium whitespace-nowrap ${text} ${
              tag === 'in-progress' ? 'text-text' : 'text-text-dim'
            }`}
          >
            <Icon size={size === 'row' ? 10 : 11} aria-hidden />
            {TAG_NAME[tag]}
          </span>
        );
      })}
    </span>
  );
}
