import Link from 'next/link';
import { redirect } from 'next/navigation';
import { after } from 'next/server';

import { BulkActionBar, SelectableRow, SelectToggle, SelectionProvider } from '@/components/BulkSelect';
import { CaptureFab } from '@/components/CaptureFab';
import { CaptureSheet } from '@/components/CaptureSheet';
import { CredentialStrip } from '@/components/CredentialStrip';
import { FailedPollStrip } from '@/components/FailedPollStrip';
import { UnreadableRepos } from '@/components/UnreadableRepos';
import { IssueSheet, IssueSheetFooter } from '@/components/IssueSheet';
import { ListFilters, TagChips } from '@/components/ListFilters';
import { ListHeader } from '@/components/ListHeader';
import { ListRow } from '@/components/ListRow';
import { SearchBox, SearchCount, SearchEmpty, SearchHit, SearchProvider } from '@/components/Search';
import { OwnerPicker } from '@/components/OwnerPicker';
import { RoutedSheet } from '@/components/RoutedSheet';
import { RowMenu } from '@/components/RowMenu';
import { WriteFailureStrip } from '@/components/WriteFailureStrip';
import { captureTargets } from '@/lib/capture';
import { itemStateOf } from '@/lib/design';
import { credentialProblems } from '@/lib/health';
import { buildList, ownersIn, searchRowsOf, type ListRowData } from '@/lib/list';
import {
  legacyListRedirect,
  listHref,
  parseMulti,
  parseState,
  type ListPosition,
} from '@/lib/listUrl';
import { mirrorFreshness } from '@/lib/mirror';
import { parseTags } from '@/lib/tags';
import { avatarStyles } from '@/lib/owner';
import { refreshForView } from '@/lib/poll';
import { knownAssignees, loadSheetItem } from '@/lib/sheet';
import { listFailures } from '@/lib/writes';
import { freshnessLabel } from './freshness';
import { captureNewIssue, dismissWriteFailures, refreshNow, retryPoll } from './actions';

/**
 * The Issues list (#71) — one flat list across every visible repo, plus the sheet layer over it.
 *
 * Reads the mirror, never GitHub, so it renders instantly and stays usable while a poll is in
 * flight. Active is everything open; Done is everything closed in the last 30 days. Newest-updated
 * first, sub-issues nested under their parents.
 *
 * **Everything is a URL param** — `state=` and `repo=` for the filter, `?item=` for the sheet,
 * `&picker=` for a picker over it, `?capture=1` for a new issue. That keeps this a server component
 * and makes a filter or a half-open sheet survive a reload. Every path back to the list goes through
 * `listHref` with this page's one `position`, so no link or action drops the filter.
 *
 * There are three client islands, and the difference between them is the rule:
 *
 *  - **`RoutedSheet`** holds no state at all. It exists only to turn Close into a navigation.
 *  - **`CaptureSheet`** holds real form state, because capture accumulates input before it writes.
 *  - **`SelectionProvider`** holds the bulk selection — a few-second gesture, not URL state.
 */
export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function IssuesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;

  // A board-era link (`board`, `view`, `closed`, …) lands on the same list at its clean address.
  const legacy = legacyListRedirect('issues', params);
  if (legacy) redirect(legacy);

  const position: ListPosition = {
    state: parseState(params.state),
    repos: parseMulti(params.repo),
    tags: parseTags(parseMulti(params.tag)),
    q: one(params.q) ?? null,
  };

  const [failures, freshness, list] = await Promise.all([
    listFailures(),
    mirrorFreshness(),
    buildList('issues', {
      state: position.state ?? 'active',
      repos: position.repos ?? [],
      tags: parseTags(position.tags ?? []),
    }),
  ]);

  // Someone is looking, so refresh — after the response is sent. Awaiting it would put a live
  // GitHub round-trip in front of every render.
  after(() => refreshForView().catch(() => undefined));

  const credential = credentialProblems();
  const rows = list.rows;

  const href = (extra: Record<string, string | undefined> = {}) =>
    listHref('issues', position, extra);
  const returnTo = href();
  const itemHref = (id: string) => href({ item: id });

  // The sheet layer. Loaded only when something is open, so the common render pays nothing for it.
  const itemId = one(params.item);
  const sheetItem = itemId ? await loadSheetItem(itemId) : null;
  const picker = sheetItem ? one(params.picker) : undefined;
  const assignees = picker === 'owner' ? await knownAssignees() : [];

  // Capture is its own layer, and never open at the same time as an item sheet.
  const capturing = !sheetItem && one(params.capture) === '1';
  const targets = capturing ? await captureTargets() : [];

  /**
   * A row with its state glyph in front (#53). The glyph is a SIBLING of the row's link, not inside
   * it — a button inside an `<a>` is invalid and every tap on it would also open the sheet.
   */
  const itemRow = (item: ListRowData, nested: boolean) => (
    <SelectableRow
      key={item.id}
      indent={6 + (nested ? 26 : 0)}
      itemId={item.id}
      number={item.number}
      // Open issues only — a closed one is reopened from its row menu, never re-closed in bulk.
      closable={(item.closable ?? false) && item.state !== 'CLOSED'}
      menu={
        <RowMenu
          itemId={item.id}
          number={item.number}
          // Only what the menu reads — the row itself carries an avatar data URI and, on a parent,
          // every child, none of which should be serialized into a client component's props.
          item={{ state: item.state, closable: item.closable, url: item.url, tags: item.tags }}
          state={itemStateOf(item)}
          returnTo={returnTo}
        />
      }
    >
      {/*
        `prefetch={false}` is load-bearing: each of these renders the ENTIRE page with that item's
        sheet open, so prefetching a screenful of rows is a full server render per row to warm a
        sheet you will open at most one of.
      */}
      <Link href={itemHref(item.id)} scroll={false} prefetch={false} className="block min-w-0 flex-1">
        <ListRow item={item} context={{ nested, lead: true }} />
      </Link>
    </SelectableRow>
  );

  return (
    // Outside the selection's key, so typing a search never remounts the box under your fingers.
    <SearchProvider initial={position.q ?? null} rows={searchRowsOf(rows)}>
      {/*
        Keyed on the filter, so changing it starts a fresh selection: ticks made on one list must
        never be acted on from another where they are not even visible. Not on the search (#73) —
        that would remount the box on every keystroke; a row the search hides unmounts instead,
        and `SelectableRow` drops it from the selection as it goes.
      */}
      <SelectionProvider key={listHref('issues', { ...position, q: null })}>
        {/*
          Each mirrored avatar declared exactly once, for every surface on this screen that draws a
          person — inlined because a cold offline start must paint every row complete (#21).
        */}
        <style
          dangerouslySetInnerHTML={{
            __html: avatarStyles([...ownersIn(rows), sheetItem?.owner, ...assignees]),
          }}
        />

        <ListHeader
          title="Issues"
          freshness={freshnessLabel(freshness)}
          onRefresh={refreshNow}
          actions={<SelectToggle />}
          filters={
            <ListFilters
              tab="issues"
              position={position}
              chips={list.repos}
              tags={<TagChips tab="issues" position={position} counts={list.tagCounts} />}
            >
              {/* Always drawn — an empty result must never take away the box that caused it. */}
            <SearchBox placeholder="Search title, #number, repo" />
            </ListFilters>
          }
          below={<BulkActionBar returnTo={returnTo} />}
        />

        <CredentialStrip problems={credential} />

        <WriteFailureStrip failures={failures} onDismiss={dismissWriteFailures} />

        {freshness.anyFailing ? (
          <FailedPollStrip
            onRetry={retryPoll}
            message={
              freshness.firstError
                ? `Last poll failed — ${freshness.firstError}. Showing the last good read.`
                : undefined
            }
          />
        ) : null}

        <UnreadableRepos repos={freshness.unreadable} />

        {rows.length === 0 ? (
          <div className="px-[16px] py-[28px]">
            {(position.repos ?? []).length > 0 ||
          (position.tags ?? []).length > 0 ||
          (position.q ?? '').trim() !== '' ? (
              <p className="text-[14px] leading-[1.4] text-text-dim">
                No matches.{' '}
                <Link href={listHref('issues', { state: position.state })} className="text-accent">
                  Clear the filters
                </Link>
                .
              </p>
            ) : (
              <p className="text-[14px] leading-[1.4] text-text-dim">
                {position.state === 'done'
                  ? 'Nothing closed in the last 30 days.'
                  : 'Nothing open. Issues from the repos on '}
                {position.state === 'done' ? null : (
                  <>
                    <Link href="/repos" className="text-accent">
                      Repos
                    </Link>{' '}
                    appear here.
                  </>
                )}
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Search (#73) runs last, over what the tab, repo and tag filters already narrowed. */}
            {rows.map((row) => (
              <SearchHit key={row.id} id={row.id}>
                <div>
                  {itemRow(row, false)}
                  {row.children?.map((child) => (
                    <SearchHit key={child.id} id={child.id}>
                      {itemRow(child, true)}
                    </SearchHit>
                  ))}
                </div>
              </SearchHit>
            ))}
            <SearchEmpty />
            <SearchCount singular="issue" plural="issues" />
          </>
        )}

        <CaptureFab href={href({ capture: '1' })} />

        {capturing ? (
          <CaptureSheet targets={targets} onCapture={captureNewIssue} returnTo={returnTo} />
        ) : null}

        {/*
          The sheet layer. A picker closes back to the issue sheet rather than to the list, so
          changing your mind costs one tap rather than re-opening the row.
        */}
        {sheetItem ? (
          picker === 'owner' ? (
            <RoutedSheet title="Owner" closeHref={itemHref(sheetItem.itemId)}>
              <OwnerPicker item={sheetItem} candidates={assignees} returnTo={returnTo} />
            </RoutedSheet>
          ) : (
            <RoutedSheet
              title="Issue"
              closeHref={returnTo}
              footer={
                <IssueSheetFooter
                  item={sheetItem}
                  sheetHref={itemHref(sheetItem.itemId)}
                  returnTo={returnTo}
                />
              }
            >
              <IssueSheet item={sheetItem} pickerHrefBase={`${itemHref(sheetItem.itemId)}&picker=`} />
            </RoutedSheet>
          )
        ) : null}
      </SelectionProvider>
    </SearchProvider>
  );
}
