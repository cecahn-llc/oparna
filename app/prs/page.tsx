import Link from 'next/link';
import { redirect } from 'next/navigation';
import { after } from 'next/server';

import { CredentialStrip } from '@/components/CredentialStrip';
import { FailedPollStrip } from '@/components/FailedPollStrip';
import { UnreadableRepos } from '@/components/UnreadableRepos';
import { ListFilters, TagChips } from '@/components/ListFilters';
import { ListHeader } from '@/components/ListHeader';
import { ListRow } from '@/components/ListRow';
import { SearchBox, SearchCount, SearchEmpty, SearchHit, SearchProvider } from '@/components/Search';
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
import { freshnessLabel } from '../issues/freshness';
import { refreshNow, retryPoll } from '../issues/actions';

/**
 * Pull requests (#71) — one flat list across every visible repo, Active (open) and Done (merged or
 * closed in the last 30 days).
 *
 * **A separate destination, never a filter over the issues list** — different lifecycles. Same
 * filter bar, same row; a PR that is not plainly open says so on the row (merged, closed, draft).
 *
 * **PR rows link straight out**, unlike issue rows which open the sheet. Reviewing happens on
 * GitHub: this screen shows you a PR needs you and gets you there.
 */
export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function PrsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;

  const legacy = legacyListRedirect('pull_requests', params);
  if (legacy) redirect(legacy);

  const position: ListPosition = {
    state: parseState(params.state),
    repos: parseMulti(params.repo),
    tags: parseTags(parseMulti(params.tag)),
    q: one(params.q) ?? null,
  };

  const [freshness, list] = await Promise.all([
    mirrorFreshness(),
    buildList('pull_requests', {
      state: position.state ?? 'active',
      repos: position.repos ?? [],
      tags: parseTags(position.tags ?? []),
    }),
  ]);

  // Refresh the polled repos, after the response — same contract as the issues tab.
  after(() => refreshForView().catch(() => undefined));

  const credential = credentialProblems();
  const rows = list.rows;

  const prRow = (row: ListRowData, nested: boolean) =>
    row.url ? (
      <a key={row.id} href={row.url} target="_blank" rel="noreferrer" className="block">
        <ListRow item={row} context={{ showAuthor: true, nested }} />
      </a>
    ) : (
      <ListRow key={row.id} item={row} context={{ showAuthor: true, nested }} />
    );

  return (
    <SearchProvider initial={position.q ?? null} rows={searchRowsOf(rows)}>
      {/* Each mirrored avatar declared once — same reason as the issues tab. */}
      <style dangerouslySetInnerHTML={{ __html: avatarStyles(ownersIn(rows)) }} />

      <ListHeader
        title="Pull requests"
        freshness={freshnessLabel(freshness)}
        onRefresh={refreshNow}
        filters={
          <ListFilters
              tab="pull_requests"
              position={position}
              chips={list.repos}
              tags={<TagChips tab="pull_requests" position={position} counts={list.tagCounts} />}
            >
            {/* Always drawn — an empty result must never take away the box that caused it. */}
            <SearchBox placeholder="Search title, #number, repo" />
          </ListFilters>
        }
      />

      <CredentialStrip problems={credential} />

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
              <Link href={listHref('pull_requests', { state: position.state })} className="text-accent">
                Clear the filters
              </Link>
              .
            </p>
          ) : (
            <p className="text-[14px] leading-[1.4] text-text-dim">
              {position.state === 'done'
                ? 'Nothing merged or closed in the last 30 days.'
                : 'No open pull requests across the repos on '}
              {position.state === 'done' ? null : (
                <>
                  <Link href="/repos" className="text-accent">
                    Repos
                  </Link>
                  .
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
                {prRow(row, false)}
                {row.children?.map((child) => (
                  <SearchHit key={child.id} id={child.id}>
                    {prRow(child, true)}
                  </SearchHit>
                ))}
              </div>
            </SearchHit>
          ))}
          <SearchEmpty />
          <SearchCount singular="pull request" plural="pull requests" />
        </>
      )}
    </SearchProvider>
  );
}
