import { Suspense } from 'react';
import Link from 'next/link';

import { GitHubPill } from '@/components/GitHubPill';
import { OwnerSquare } from '@/components/OwnerSquare';
import { RowMenu } from '@/components/RowMenu';
import { STATE_LABEL, StateGlyph } from '@/components/StateGlyph';
import { TagMarkers } from '@/components/TagMarkers';
import { prepareBodyHtml } from '@/lib/bodyHtml';
import { itemStateOf } from '@/lib/design';
import { fetchIssueBodyHTML } from '@/lib/github/issueBody';
import type { SheetItem } from '@/lib/sheet';

/**
 * Frame 5 — the issue sheet, as a reading view (#54).
 *
 * It used to be four field rows and an Open on GitHub button, under a rule that it must not grow
 * beyond that. #54 retires the rule: during a cleanup sweep, "is this done or dead?" is answered by
 * the issue's own text, so a sheet that cannot show it sends every judgement call to GitHub. It now
 * reads like a notes app's item detail — the title, one compact line of fields, the body — with
 * **Actions | Close** pinned underneath (`IssueSheetFooter`).
 *
 * One line of fields — the owner (tappable into its picker; it is not in the menu), the issue's
 * own state, and its labels — then the body, which is what you came to read. Status, Priority and
 * Board went with the boards in #71.
 */
export type IssueSheetProps = {
  item: SheetItem;
  /** `/issues?item=…&picker=` — each field appends its own picker name. */
  pickerHrefBase: string;
};

export function IssueSheet({ item, pickerHrefBase }: IssueSheetProps) {
  const state = itemStateOf(item);
  return (
    <>
      <div className="flex w-full flex-col gap-[6px] px-[16px] pt-[10px] pb-[12px]">
        <div className="flex w-full items-center justify-between gap-[10px]">
          <span className="flex items-center gap-[6px] font-mono text-[11px] text-text-dim">
            {item.repo}
            {item.number === null ? null : item.url ? (
              <GitHubPill number={item.number} url={item.url} />
            ) : (
              ` #${item.number}`
            )}
          </span>
          {item.updatedLabel ? (
            <span className="text-[11px] text-text-faint">{item.updatedLabel}</span>
          ) : null}
        </div>
        <h2 className="text-[17px] leading-[1.3] font-semibold text-text">{item.title}</h2>

        <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] pt-[2px] text-[13px]">
          <Link href={`${pickerHrefBase}owner`} scroll={false} className="flex items-center gap-[6px]">
            <OwnerSquare owner={item.owner} size="sheet" />
            <span className={item.owner ? 'text-text' : 'text-text-dim'}>
              {item.owner?.login ?? 'Unassigned'}
            </span>
          </Link>

          <span className="flex items-center gap-[5px]">
            <StateGlyph state={state} size={13} />
            <span className="text-text-dim">{STATE_LABEL[state]}</span>
          </span>

          {item.tags.includes('in-progress') ? <TagMarkers tags={['in-progress']} size="sheet" /> : null}

          {item.labels.map((label) => (
            <span
              key={label}
              className="rounded-[10px] border border-border-strong px-[7px] py-[1px] text-[11px] text-text-dim"
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="border-t border-border px-[16px] pt-[12px]">
        {item.closable ? (
          <Suspense fallback={<p className="text-[13px] text-text-faint">Loading the issue…</p>}>
            <IssueBody issueNodeId={item.issueNodeId} />
          </Suspense>
        ) : (
          // Only issues open this sheet; anything else has no body fetch behind it.
          <p className="text-[13px] text-text-faint">Open it on GitHub to read it.</p>
        )}
      </div>
    </>
  );
}

/**
 * The body, fetched when the sheet opens. Its own component so it can suspend: the header and
 * fields above come from the mirror and paint at once, and this arrives when GitHub answers.
 */
async function IssueBody({ issueNodeId }: { issueNodeId: string }) {
  const result = await fetchIssueBodyHTML(issueNodeId);

  if (!result.ok) {
    return (
      <p className="text-[13px] text-text-faint">
        Couldn&apos;t load the issue from GitHub ({result.error}). The fields above are current.
      </p>
    );
  }

  if (result.html.trim() === '') {
    return <p className="text-[13px] text-text-faint">This issue has no description.</p>;
  }

  return (
    <div className="gh-body" dangerouslySetInnerHTML={{ __html: prepareBodyHtml(result.html) }} />
  );
}

/**
 * Actions | Close — the detail bar (#54).
 *
 * Actions is the row's own menu, opening upward. Its `returnTo` is this sheet rather than the list,
 * which is what keeps the sheet open after closing an issue from it — read, act, then leave.
 */
export function IssueSheetFooter({
  item,
  sheetHref,
  returnTo,
}: {
  item: SheetItem;
  /** This sheet's own URL — where an action returns to. */
  sheetHref: string;
  /** The list's position — where Close returns to. */
  returnTo: string;
}) {
  return (
    <div className="flex w-full gap-[10px]">
      <RowMenu
        variant="sheet"
        itemId={item.itemId}
        number={item.number ?? 0}
        item={{ state: item.state, closable: item.closable, url: item.url, tags: item.tags }}
        state={itemStateOf(item)}
        returnTo={sheetHref}
      />
      <Link
        href={returnTo}
        scroll={false}
        replace
        className="flex flex-1 items-center justify-center rounded-[9px] border border-border-strong bg-bg py-[12px] text-[15px] font-semibold text-text"
      >
        Close
      </Link>
    </div>
  );
}
