import { ChevronDown } from 'lucide-react';

import { REPO_HUE_CLASS, itemStateOf, type ListItem, type RowContext } from '@/lib/design';

import { GitHubPill } from './GitHubPill';
import { OwnerSquare } from './OwnerSquare';
import { STATE_LABEL, StateGlyph } from './StateGlyph';
import { TagMarkers } from './TagMarkers';

/**
 * The row. Two lines: the title you came to read, then the minimum needed to place it — which repo
 * it is in and who has it. A PR that is not plainly open says so (merged, closed, draft), because
 * on the PRs tab there is no leading glyph to say it.
 *
 * **It takes its context rather than growing variants.** One `RowContext`, read once, keeps a
 * boolean prop per situation from multiplying into states nobody has considered.
 */
export type ListRowProps = {
  item: ListItem;
  context?: RowContext;
};

export function ListRow({ item, context = {} }: ListRowProps) {
  const { nested = false, lead = false, showAuthor = false } = context;

  // A nested child indents 26 — depth readable from position alone (frames P0-C/P0-D).
  const padLeft = nested ? 'pl-[26px]' : 'pl-row-x';
  // Only a PR carries its state on the row; an issue's sits in front of it as the menu glyph.
  const prState = item.kind === 'PullRequest' ? itemStateOf(item) : null;

  // With a lead, the wrapper that holds the circle owns the indent, the border and the background —
  // it has to, or the border would stop short of the circle and the circle would not indent with
  // its row.
  const frame = lead ? '' : `border-b border-border bg-bg ${padLeft}`;

  return (
    <div
      className={`flex w-full flex-col gap-[7px] py-[10px] pr-row-x ${frame}`}
    >
      {/*
        Title and number are one text node with two spaces between them, so the pair wraps as a
        single paragraph. The trade is that the number cannot be tinted separately; `pre-wrap` is
        what stops HTML from collapsing the two spaces back into one.
      */}
      <p className="whitespace-pre-wrap text-[14px] leading-[1.35] text-text">
        {/* On the Issues tab the number is the way out to GitHub (#53). A draft has no page, so it
            keeps the plain number. */}
        {lead && item.url ? (
          <>
            {`${item.title}  `}
            <GitHubPill number={item.number} url={item.url} />
          </>
        ) : (
          `${item.title}  #${item.number}`
        )}
      </p>

      <div className="flex w-full items-center justify-between gap-[9px]">
        <span className="flex min-w-0 flex-wrap items-center gap-x-[9px] gap-y-[4px]">
          <span className="flex items-center gap-[6px]">
            <span className={`size-[6px] shrink-0 rounded-full ${REPO_HUE_CLASS[item.hue]}`} />
            <span className="font-mono text-[10px] text-text-dim">{item.repo}</span>
          </span>

          {/* Merged and closed-unmerged must not look alike: different glyph, different word. */}
          {prState && prState !== 'open' ? (
            <span className="inline-flex items-center gap-[4px]" data-pr-state={prState}>
              <StateGlyph state={prState} size={12} />
              <span className="text-[10px] font-medium text-text-dim">{STATE_LABEL[prState]}</span>
            </span>
          ) : null}

          {/*
            The author, ahead of and apart from the assignee (#50): on a PR the two are often
            different people, and "whose work am I about to merge" is the question this answers.
            The face plus the login, because the face alone is the one you already expect to see.
          */}
          {showAuthor && item.author ? (
            <span className="flex items-center gap-[5px]" title={`Opened by ${item.author.login}`}>
              <OwnerSquare owner={item.author} />
              <span className="font-mono text-[10px] text-text-dim">{item.author.login}</span>
            </span>
          ) : null}

          {/* An author who assigned themselves is already on the row — the face once is enough. */}
          {showAuthor && item.author && item.owner?.login === item.author.login ? null : (
            <OwnerSquare owner={item.owner} />
          )}

          {item.tags && item.tags.length > 0 ? <TagMarkers tags={item.tags} /> : null}
        </span>

        {/*
          A parent says how much is tucked inside it. `done` appears ONLY when it is non-zero, which
          is what keeps a finished parent (`6 sub-issues · 6 done`) from reading identically to an
          unstarted one (`3 sub-issues`) — the trap #15 names in its own rabbit holes, settled in
          Phase 0 without adding a new signal to the row.
        */}
        {item.subIssues ? (
          <span className="flex shrink-0 items-center gap-[5px]">
            <ChevronDown size={13} aria-hidden className="text-text-faint" />
            <span className="font-mono text-[10px] text-text-faint">
              {item.subIssues.total} sub-issue{item.subIssues.total === 1 ? '' : 's'}
              {item.subIssues.done > 0 ? ` · ${item.subIssues.done} done` : ''}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

