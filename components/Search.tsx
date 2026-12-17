'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { Search as SearchIcon, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';

import { normalizeQuery, visibleIds, type SearchRow } from '@/lib/search';

/**
 * The search box (#73) and the client filter behind it — Issues, PRs and Remote Start.
 *
 * **Filters the rows already sent; there is no search endpoint.** The page stays a server
 * component that renders every row; each row is wrapped in a `SearchHit`, which this provider shows
 * or hides by `visibleIds` — the same pure `matchQuery` the tests pin. Because the provider starts
 * from the URL's `q`, the server render is already filtered: a reload with `?q=` doesn't flash.
 *
 * **The query lives in the URL**, written with `router.replace` (no history entry) a beat after
 * typing stops. That re-renders the page with `q` in its position, so every link — chips, the
 * sheet, Close — carries it, and Back after opening an item lands on the same search.
 *
 * No keyboard shortcuts, by decision (2026-12-14): it's just a box.
 */

const DEBOUNCE_MS = 150;

type SearchState = {
  query: string;
  setQuery: (q: string) => void;
  /** Drop a URL write still waiting on the debounce — a link carrying the query is about to win. */
  cancelPending: () => void;
  visible: Set<string>;
  count: number;
  total: number;
};

const SearchContext = createContext<SearchState | null>(null);

function useSearch(): SearchState {
  const ctx = useContext(SearchContext);
  if (!ctx) throw new Error('Search components must sit inside <SearchProvider>');
  return ctx;
}

export function SearchProvider({
  initial,
  rows,
  children,
}: {
  /** `q` as the server read it from the URL. */
  initial: string | null;
  /** Every row on the screen, keyed for search — ids match the `SearchHit`s. */
  rows: SearchRow[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQueryState] = useState(initial ?? '');

  // What this box last wrote to the URL. When the server's `q` changes to something else — a
  // "Clear the filters" link, Back to an older search — the URL wins and the box follows it. (The
  // adjust-state-while-rendering pattern, so there is no frame showing the old text.)
  const [written, setWritten] = useState(initial ?? '');
  const [seen, setSeen] = useState(initial ?? '');
  if ((initial ?? '') !== seen) {
    setSeen(initial ?? '');
    if ((initial ?? '') !== written) {
      setWritten(initial ?? '');
      setQueryState(initial ?? '');
    }
  }

  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const setQuery = useCallback(
    (q: string) => {
      setQueryState(q);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const trimmed = q.trim();
        // Every other param survives — tab, repos, tags, a Remote Start banner.
        const params = new URLSearchParams(window.location.search);
        if (trimmed === (params.get('q') ?? '').trim()) return;
        setWritten(trimmed === '' ? '' : q);
        if (trimmed === '') params.delete('q');
        else params.set('q', q);
        const search = params.toString();
        router.replace(search ? `${pathname}?${search}` : pathname, {
          scroll: false,
        });
      }, DEBOUNCE_MS);
    },
    [router, pathname],
  );

  const cancelPending = useCallback(() => window.clearTimeout(timer.current), []);

  const { ids, count } = useMemo(() => visibleIds(rows, query), [rows, query]);
  const value = useMemo(
    () => ({ query, setQuery, cancelPending, visible: ids, count, total: rows.length }),
    [query, setQuery, cancelPending, ids, count, rows.length],
  );
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}

/** The always-visible input. `type="search"` gives the phone a Search key and no autocorrect. */
export function SearchBox({ placeholder = 'Search' }: { placeholder?: string }) {
  const { query, setQuery } = useSearch();
  return (
    <div role="search" className="px-[16px]">
      <div className="relative">
        <SearchIcon
          size={14}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-[10px] -translate-y-1/2 text-text-faint"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          // 16px on the phone, or iOS zooms the page on focus; 13px from `sm` up.
          className="w-full appearance-none rounded-[8px] border border-border-strong bg-bg py-[7px] pr-[34px] pl-[30px] text-[16px] leading-[1.3] text-text placeholder:text-text-faint focus:border-accent focus:outline-none sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
        />
        {query !== '' ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            title="Clear search"
            className="absolute top-1/2 right-[4px] flex size-[28px] -translate-y-1/2 items-center justify-center rounded-[6px] text-text-faint hover:text-text"
          >
            <X size={14} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** A row, shown only while it (or, for a parent, one of its children) matches. */
export function SearchHit({ id, children }: { id: string; children: React.ReactNode }) {
  const { visible } = useSearch();
  return visible.has(id) ? <>{children}</> : null;
}

/** "No matches" — only when a query hid every row there was. */
export function SearchEmpty() {
  const { query, setQuery, count, total } = useSearch();
  if (total === 0 || count > 0 || normalizeQuery(query) === '') return null;
  return (
    <div className="px-[16px] py-[28px]">
      <p className="text-[14px] leading-[1.4] text-text-dim">
        No matches for <span className="text-text">“{query.trim()}”</span>.{' '}
        <button type="button" onClick={() => setQuery('')} className="text-accent">
          Clear the search
        </button>
        .
      </p>
    </div>
  );
}

/** The footer count, after search: "12 issues", or "3 of 12 issues" while a query narrows it. */
export function SearchCount({ singular, plural }: { singular: string; plural: string }) {
  const { count, total, query } = useSearch();
  if (count === 0) return null;
  const noun = total === 1 ? singular : plural;
  return (
    <p className="px-[16px] py-[14px] text-[11px] text-text-faint">
      {normalizeQuery(query) === '' ? `${total} ${noun}` : `${count} of ${total} ${noun}`}
    </p>
  );
}

/**
 * A group (a repo band and its rows), shown while any of its rows match — so a search never leaves
 * a heading standing over nothing.
 */
export function SearchAny({ ids, children }: { ids: readonly string[]; children: React.ReactNode }) {
  const { visible } = useSearch();
  return ids.some((id) => visible.has(id)) ? <>{children}</> : null;
}

/**
 * A filter link that carries the search as it is typed, not as the URL last heard it.
 *
 * The box writes `q` to the URL a beat after typing stops. A chip tapped inside that beat would
 * navigate without the query, and the late write — built from the old URL — would then replace the
 * chip's URL, losing the filter. So the href takes the live query, and a click cancels the pending
 * write. Outside a `SearchProvider` it is a plain link.
 */
export function QueryLink({
  href,
  ...props
}: Omit<React.ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const ctx = useContext(SearchContext);
  if (!ctx) return <Link href={href} {...props} />;
  const [path, search = ''] = href.split('?');
  const params = new URLSearchParams(search);
  if (ctx.query.trim() === '') params.delete('q');
  else params.set('q', ctx.query);
  const qs = params.toString();
  return (
    <Link
      {...props}
      href={qs ? `${path}?${qs}` : path}
      onClick={(e) => {
        ctx.cancelPending();
        props.onClick?.(e);
      }}
    />
  );
}
