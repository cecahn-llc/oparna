/**
 * Reading issues and pull requests straight from repos (#70).
 *
 * Replaced the Projects board queries. One GraphQL document asks up to ten repos at once, each
 * under its own alias (`r0` … `r9: repository(owner:, name:)`), so a pass over ~40 repos is a handful
 * of requests rather than one per repo.
 *
 * Per repo it asks for:
 *  - issues updated since the window opened (`filterBy: {since}` — a full DateTime, unlike the
 *    date-only Projects filter the board mirror had to live with);
 *  - pull requests, newest-updated first — there is no `since` filter on PRs, so the reader stops at
 *    the first one older than the window;
 *  - on a **full** pass, additionally every open issue and PR, whatever its age, so the mirror can
 *    prune what is no longer open;
 *  - the open issue and PR totals, which feed `repos.open_count` and therefore visibility.
 *
 * A repo whose page is full while still inside its window is paged on its own afterwards (`after:`
 * cursor), so one busy repo never forces the other nine to page.
 *
 * Everything that shapes a query or reads a response is a pure function, so the query's shape and
 * the mapping are asserted in tests rather than eyeballed against a live API.
 */

import { graphqlPartial, type PathError, type RateLimit } from './client';

/** Repos per request. Ten keeps the document small and one bad repo's blast radius tiny. */
export const BATCH_SIZE = 10;

/**
 * Page sizes. Cost is driven by `first` × nested `first`, not by what comes back, so the
 * since-filtered page is kept modest: a quiet repo returns nothing either way, and a busy one pages.
 */
export const RECENT_PAGE = 50;
export const OPEN_PAGE = 100;
const ASSIGNEES_PAGE = 10;
const LABELS_PAGE = 20;
const CLOSING_PAGE = 5;

/** Safety bound on follow-up pages for one connection of one repo. */
const MAX_FOLLOW_UP_PAGES = 30;

export type RepoWindow = {
  /** `owner/name`. */
  repo: string;
  /** Unix seconds. Items updated at or after this are fetched. */
  since: number;
  /** A full pass also reads every open issue and PR, and is what lets the mirror prune. */
  full: boolean;
};

export type RepoItem = {
  nodeId: string;
  kind: 'Issue' | 'PullRequest';
  repo: string;
  number: number;
  title: string;
  state: string;
  stateReason: string | null;
  headRefName: string | null;
  url: string;
  author: string | null;
  authorAvatarUrl: string | null;
  updatedAt: number | null;
  assignees: { login: string; name: string | null; avatarUrl: string | null }[];
  parentNodeId: string | null;
  subIssuesTotal: number;
  subIssuesCompleted: number;
  labels: string[];
  closedAt: number | null;
  mergedAt: number | null;
  isDraft: boolean;
  /** `owner/name#n`, PRs only. */
  closingRefs: string[];
};

/* ───────────────────────────────────  fragments  ─────────────────────────────────── */

const ISSUE_FIELDS = /* GraphQL */ `
  __typename
  id
  number
  title
  state
  stateReason
  url
  updatedAt
  closedAt
  author { login }
  repository { nameWithOwner }
  assignees(first: ${ASSIGNEES_PAGE}) { nodes { login name avatarUrl(size: 64) } }
  labels(first: ${LABELS_PAGE}) { nodes { name } }
  parent { id }
  subIssuesSummary { total completed }
`;

const PR_FIELDS = /* GraphQL */ `
  __typename
  id
  number
  title
  state
  url
  updatedAt
  closedAt
  mergedAt
  isDraft
  headRefName
  author { login avatarUrl(size: 64) }
  repository { nameWithOwner }
  assignees(first: ${ASSIGNEES_PAGE}) { nodes { login name avatarUrl(size: 64) } }
  labels(first: ${LABELS_PAGE}) { nodes { name } }
  closingIssuesReferences(first: ${CLOSING_PAGE}) { nodes { number repository { nameWithOwner } } }
`;

const ORDER = 'orderBy: {field: UPDATED_AT, direction: DESC}';

/** The four connections a repo can be read through. */
export type Conn = 'issues' | 'pullRequests' | 'open' | 'openPrs';

/** A connection's selection, given its arguments. `extra` is the comma-joined extra args. */
function connection(conn: Conn, first: number, extra: string): string {
  const pager = 'pageInfo { hasNextPage endCursor }';
  switch (conn) {
    case 'issues':
      return `issues(first: ${first}, ${ORDER}${extra}) { ${pager} nodes { ${ISSUE_FIELDS} } }`;
    case 'pullRequests':
      return `pullRequests(first: ${first}, ${ORDER}${extra}) { ${pager} nodes { ${PR_FIELDS} } }`;
    case 'open':
      return `open: issues(first: ${first}, states: OPEN, ${ORDER}${extra}) { ${pager} nodes { ${ISSUE_FIELDS} } }`;
    case 'openPrs':
      return `openPrs: pullRequests(first: ${first}, states: OPEN, ${ORDER}${extra}) { ${pager} nodes { ${PR_FIELDS} } }`;
  }
}

function splitRepo(repo: string): { owner: string; name: string } {
  const [owner, name] = repo.split('/');
  return { owner, name };
}

const iso = (epoch: number) => new Date(epoch * 1000).toISOString();

/**
 * The batch document for up to `BATCH_SIZE` repos.
 *
 * Owner, name and `since` travel as variables, never interpolated — a repo name is data that came
 * from a git remote, and nothing from disk gets spliced into a query string.
 */
export function buildBatchQuery(windows: RepoWindow[]): {
  query: string;
  variables: Record<string, unknown>;
} {
  if (windows.length === 0 || windows.length > BATCH_SIZE) {
    throw new Error(`a batch is 1–${BATCH_SIZE} repos, got ${windows.length}`);
  }

  const params: string[] = [];
  const fields: string[] = [];
  const variables: Record<string, unknown> = {};

  windows.forEach((w, i) => {
    const { owner, name } = splitRepo(w.repo);
    params.push(`$o${i}: String!`, `$n${i}: String!`, `$s${i}: DateTime!`);
    variables[`o${i}`] = owner;
    variables[`n${i}`] = name;
    variables[`s${i}`] = iso(w.since);

    const parts = [
      // GitHub's own spelling — the remote's can differ in case, or be the old name of a repo
      // since renamed or transferred. The mirror re-keys the repo to this (#79 review).
      'nameWithOwner',
      // Its numeric id, which no rename or transfer changes — what a repo row is matched on.
      'databaseId',
      'openIssues: issues(states: OPEN) { totalCount }',
      'openPrsCount: pullRequests(states: OPEN) { totalCount }',
      connection('issues', RECENT_PAGE, `, filterBy: {since: $s${i}}`),
      connection('pullRequests', RECENT_PAGE, ''),
    ];
    if (w.full) parts.push(connection('open', OPEN_PAGE, ''), connection('openPrs', OPEN_PAGE, ''));

    fields.push(`r${i}: repository(owner: $o${i}, name: $n${i}) {\n    ${parts.join('\n    ')}\n  }`);
  });

  const query = `query RepoBatch(${params.join(', ')}) {\n  rateLimit { cost remaining limit }\n  ${fields.join('\n  ')}\n}`;
  return { query, variables };
}

/** A follow-up page of one connection of one repo — the overflow path. */
export function buildPageQuery(
  repo: string,
  conn: Conn,
  after: string,
  since: number,
): { query: string; variables: Record<string, unknown> } {
  const { owner, name } = splitRepo(repo);
  const needsSince = conn === 'issues';
  const extra = `, after: $after${needsSince ? ', filterBy: {since: $s}' : ''}`;
  const first = conn === 'open' || conn === 'openPrs' ? OPEN_PAGE : RECENT_PAGE;
  const query = `query RepoPage($o: String!, $n: String!, $after: String!${needsSince ? ', $s: DateTime!' : ''}) {
  rateLimit { cost remaining limit }
  r0: repository(owner: $o, name: $n) {
    ${connection(conn, first, extra)}
  }
}`;
  const variables: Record<string, unknown> = { o: owner, n: name, after };
  if (needsSince) variables.s = iso(since);
  return { query, variables };
}

/* ────────────────────────────────────  mapping  ──────────────────────────────────── */

type RawNode = {
  __typename?: string;
  id?: string;
  number?: number;
  title?: string;
  state?: string;
  stateReason?: string | null;
  url?: string;
  updatedAt?: string;
  closedAt?: string | null;
  mergedAt?: string | null;
  isDraft?: boolean;
  headRefName?: string;
  author?: { login: string; avatarUrl?: string | null } | null;
  repository?: { nameWithOwner: string } | null;
  assignees?: { nodes: { login: string; name?: string | null; avatarUrl?: string | null }[] };
  labels?: { nodes: { name: string }[] } | null;
  closingIssuesReferences?: {
    nodes: { number: number; repository: { nameWithOwner: string } }[];
  } | null;
  parent?: { id: string } | null;
  subIssuesSummary?: { total: number; completed: number } | null;
};

export type RawPage = {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: (RawNode | null)[];
};

export type RawRepo = {
  nameWithOwner?: string;
  databaseId?: number | null;
  openIssues?: { totalCount: number };
  openPrsCount?: { totalCount: number };
  issues?: RawPage;
  pullRequests?: RawPage;
  open?: RawPage;
  openPrs?: RawPage;
};

export function toEpoch(isoString: string | null | undefined): number | null {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/** One issue or PR node, flattened. Null for a node that is not one (or came back redacted). */
export function mapNode(node: RawNode | null, fallbackRepo: string): RepoItem | null {
  if (!node?.id || (node.__typename !== 'Issue' && node.__typename !== 'PullRequest')) return null;
  const isPr = node.__typename === 'PullRequest';

  return {
    nodeId: node.id,
    kind: node.__typename,
    repo: node.repository?.nameWithOwner ?? fallbackRepo,
    number: node.number ?? 0,
    title: node.title ?? '(untitled)',
    state: node.state ?? 'OPEN',
    stateReason: node.stateReason ?? null,
    headRefName: isPr ? (node.headRefName ?? null) : null,
    url: node.url ?? '',
    author: node.author?.login ?? null,
    // Issue authors are not drawn anywhere, so only a PR's picture is kept (#50).
    authorAvatarUrl: isPr ? (node.author?.avatarUrl ?? null) : null,
    updatedAt: toEpoch(node.updatedAt),
    assignees: (node.assignees?.nodes ?? []).map((a) => ({
      login: a.login,
      name: a.name ?? null,
      avatarUrl: a.avatarUrl ?? null,
    })),
    parentNodeId: node.parent?.id ?? null,
    subIssuesTotal: node.subIssuesSummary?.total ?? 0,
    subIssuesCompleted: node.subIssuesSummary?.completed ?? 0,
    labels: (node.labels?.nodes ?? []).map((l) => l.name),
    closedAt: toEpoch(node.closedAt),
    mergedAt: toEpoch(node.mergedAt),
    isDraft: node.isDraft ?? false,
    closingRefs: (node.closingIssuesReferences?.nodes ?? []).map(
      (r) => `${r.repository.nameWithOwner}#${r.number}`,
    ),
  };
}

/**
 * Whether a connection needs another page, given the window.
 *
 * - `issues` is filtered server-side, so every page is inside the window: follow `hasNextPage`.
 * - `pullRequests` is not, so stop at the first item older than the window.
 * - `open` / `openPrs` must be read to the end, or a prune would delete what it never reached.
 */
export function needsMore(conn: Conn, page: RawPage, since: number): boolean {
  if (!page.pageInfo.hasNextPage || page.nodes.length === 0 || !page.pageInfo.endCursor) return false;
  if (conn !== 'pullRequests') return true;
  const last = page.nodes[page.nodes.length - 1];
  const updated = toEpoch(last?.updatedAt);
  return updated !== null && updated >= since;
}

/** Map a page's nodes, dropping PRs older than the window (they are outside what was asked). */
export function mapPage(conn: Conn, page: RawPage, repo: string, since: number): RepoItem[] {
  const items = page.nodes
    .map((n) => mapNode(n, repo))
    .filter((i): i is RepoItem => i !== null);
  if (conn !== 'pullRequests') return items;
  return items.filter((i) => i.updatedAt !== null && i.updatedAt >= since);
}

/* ───────────────────────────────────  fetching  ─────────────────────────────────── */

export type RepoFetch = {
  repo: string;
  /** GitHub's `nameWithOwner` for this repo, when it answered. May differ from `repo`. */
  canonical: string | null;
  /** GitHub's numeric repository id, when it answered — stable across renames and transfers. */
  githubId: number | null;
  full: boolean;
  /** Null when this repo's alias errored — nothing else here is meaningful then. */
  error: string | null;
  /** Every item read, keyed by node id (the same item can arrive through two connections). */
  items: Map<string, RepoItem>;
  /** Node ids seen in the open sets. Only set on a full pass where both open reads completed. */
  openSeen: Set<string> | null;
  /**
   * A full pass that could not read its open sets to the end (too many to page, or a set missing).
   * Not an error — what arrived is stored — but it cannot prune.
   */
  openIncomplete: boolean;
  openCount: number | null;
  /** This repo's share of the batch cost, plus its own follow-up pages. */
  cost: number;
};

export type BatchFetch = {
  repos: RepoFetch[];
  cost: number;
  requests: number;
  remaining: number | null;
};

/**
 * Split a batch response's errors by alias — `r3` → index 3 — keeping only the errors that cost
 * the repo itself. Exported for testing.
 *
 * An error is the repo's only when its path IS the alias (`['r3']`) or the alias came back null.
 * A nested one — an unreadable `parent`, a `closingIssuesReferences` pointing into a private repo —
 * nulls one field of one node, and the rest of that repo's data is still good: blaming the whole
 * repo would throw it away and keep `lastSuccessAt` from ever moving. Those are logged instead.
 */
export function errorsByAlias(
  errors: PathError[],
  data: Record<string, unknown>,
): Map<number, string> {
  const out = new Map<number, string>();
  for (const e of errors) {
    const alias = e.path[0];
    if (typeof alias !== 'string') continue;
    const m = /^r(\d+)$/.exec(alias);
    if (!m) continue;
    const i = Number(m[1]);
    const text = e.type ? `${e.type}: ${e.message}` : e.message;
    if (e.path.length > 1 && data[alias] != null) {
      console.warn(`[repoItems] partial error at ${e.path.join('.')}: ${text}`);
      continue;
    }
    if (!out.has(i)) out.set(i, text);
  }
  return out;
}

type BatchData = { rateLimit?: RateLimit } & Record<string, RawRepo | null | RateLimit | undefined>;

/**
 * Read one batch of repos, then page whichever of them overflowed.
 *
 * Never throws for one repo's failure — a `NOT_FOUND` alias becomes that repo's `error`. It throws
 * only when the request as a whole failed (network, 401, malformed), which the caller records
 * against every repo in the batch.
 */
export async function fetchRepoBatch(windows: RepoWindow[]): Promise<BatchFetch> {
  const { query, variables } = buildBatchQuery(windows);
  const result = await graphqlPartial<BatchData>(query, variables);

  let cost = result.rateLimit?.cost ?? 0;
  let requests = 1;
  let remaining: number | null = result.rateLimit?.remaining ?? null;
  const share = windows.length > 0 ? cost / windows.length : 0;
  const aliasErrors = errorsByAlias(result.errors, result.data);

  const out: RepoFetch[] = [];

  for (const [i, w] of windows.entries()) {
    const raw = result.data[`r${i}`] as RawRepo | null | undefined;
    const fetch: RepoFetch = {
      repo: w.repo,
      canonical: null,
      githubId: null,
      full: w.full,
      error: null,
      items: new Map(),
      openSeen: null,
      openIncomplete: false,
      openCount: null,
      cost: share,
    };
    out.push(fetch);

    if (!raw || aliasErrors.has(i)) {
      fetch.error = aliasErrors.get(i) ?? 'repository not found';
      continue;
    }

    fetch.canonical = raw.nameWithOwner ?? null;
    fetch.githubId = raw.databaseId ?? null;
    fetch.openCount = (raw.openIssues?.totalCount ?? 0) + (raw.openPrsCount?.totalCount ?? 0);

    const conns: Conn[] = w.full ? ['issues', 'pullRequests', 'open', 'openPrs'] : ['issues', 'pullRequests'];
    let openComplete = w.full;
    const openSeen = new Set<string>();

    for (const conn of conns) {
      let page = raw[conn];
      if (!page) {
        if (conn === 'open' || conn === 'openPrs') openComplete = false;
        continue;
      }
      let pages = 0;
      for (;;) {
        for (const item of mapPage(conn, page, fetch.canonical ?? w.repo, w.since)) {
          fetch.items.set(item.nodeId, item);
          if (conn === 'open' || conn === 'openPrs') openSeen.add(item.nodeId);
        }
        if (!needsMore(conn, page, w.since)) break;
        if (pages >= MAX_FOLLOW_UP_PAGES) {
          console.warn(`[repoItems] stopped paging ${w.repo} ${conn} after ${pages} follow-ups`);
          if (conn === 'open' || conn === 'openPrs') openComplete = false;
          break;
        }
        pages += 1;
        try {
          const next = buildPageQuery(w.repo, conn, page.pageInfo.endCursor as string, w.since);
          const res = await graphqlPartial<{ r0: RawRepo | null; rateLimit?: RateLimit }>(
            next.query,
            next.variables,
          );
          requests += 1;
          cost += res.rateLimit?.cost ?? 0;
          fetch.cost += res.rateLimit?.cost ?? 0;
          remaining = res.rateLimit?.remaining ?? remaining;
          const nextPage = res.data.r0?.[conn];
          if (!nextPage) {
            if (conn === 'open' || conn === 'openPrs') openComplete = false;
            break;
          }
          page = nextPage;
        } catch (err) {
          // A failed follow-up loses this repo's tail, so its error says so — and a partial open
          // set must never drive a prune.
          fetch.error = `paging ${conn}: ${err instanceof Error ? err.message : String(err)}`;
          if (conn === 'open' || conn === 'openPrs') openComplete = false;
          break;
        }
      }
    }

    if (openComplete) fetch.openSeen = openSeen;
    else if (w.full) fetch.openIncomplete = true;
  }

  return { repos: out, cost, requests, remaining };
}

/* ────────────────────────────────────  probing  ──────────────────────────────────── */

/**
 * Repos per probe request. A probe alias asks for four tiny connections (cost ≈ 4/100 each), so
 * fifty repos are about two points — against ~25 for one content batch of ten.
 */
export const PROBE_BATCH = 50;

/**
 * The change probe: for each repo, the newest issue's and PR's `updatedAt`, plus the open totals.
 *
 * **Measured 2026-12-15:** an incremental content read of all 42 discovered repos cost 105 points
 * with nothing changed — `rateLimit.cost` follows `first` × nested `first`, not what comes back. At
 * a page-load refresh cadence that would eat the hourly budget. So an incremental pass probes first
 * and reads content only for repos whose newest item moved inside the window.
 */
export function buildProbeQuery(repos: string[]): {
  query: string;
  variables: Record<string, unknown>;
} {
  if (repos.length === 0 || repos.length > PROBE_BATCH) {
    throw new Error(`a probe is 1–${PROBE_BATCH} repos, got ${repos.length}`);
  }
  const params: string[] = [];
  const fields: string[] = [];
  const variables: Record<string, unknown> = {};
  repos.forEach((repo, i) => {
    const { owner, name } = splitRepo(repo);
    params.push(`$o${i}: String!`, `$n${i}: String!`);
    variables[`o${i}`] = owner;
    variables[`n${i}`] = name;
    fields.push(
      `r${i}: repository(owner: $o${i}, name: $n${i}) { nameWithOwner databaseId ` +
        'openIssues: issues(states: OPEN) { totalCount } ' +
        'openPrsCount: pullRequests(states: OPEN) { totalCount } ' +
        `newestIssue: issues(first: 1, ${ORDER}) { nodes { updatedAt } } ` +
        `newestPr: pullRequests(first: 1, ${ORDER}) { nodes { updatedAt } } }`,
    );
  });
  const query = `query RepoProbe(${params.join(', ')}) {\n  rateLimit { cost remaining limit }\n  ${fields.join('\n  ')}\n}`;
  return { query, variables };
}

export type ProbeResult = {
  repo: string;
  /** GitHub's `nameWithOwner`, when it answered. */
  canonical: string | null;
  /** GitHub's numeric repository id, when it answered. */
  githubId: number | null;
  /** Newest `updatedAt` across issues and PRs, unix seconds. Null for an empty repo. */
  newest: number | null;
  openCount: number | null;
  error: string | null;
};

type RawProbe = {
  nameWithOwner?: string;
  databaseId?: number | null;
  openIssues?: { totalCount: number };
  openPrsCount?: { totalCount: number };
  newestIssue?: { nodes: { updatedAt: string }[] };
  newestPr?: { nodes: { updatedAt: string }[] };
};

/** Probe up to `PROBE_BATCH` repos in one request. Per-repo errors, like the content batch. */
export async function probeRepos(
  repos: string[],
): Promise<{ results: ProbeResult[]; cost: number; remaining: number | null }> {
  const { query, variables } = buildProbeQuery(repos);
  const res = await graphqlPartial<Record<string, RawProbe | null>>(query, variables);
  const aliasErrors = errorsByAlias(res.errors, res.data);

  const results = repos.map((repo, i): ProbeResult => {
    const raw = res.data[`r${i}`] as RawProbe | null | undefined;
    if (!raw || aliasErrors.has(i)) {
      return {
        repo,
        canonical: null,
        githubId: null,
        newest: null,
        openCount: null,
        error: aliasErrors.get(i) ?? 'repository not found',
      };
    }
    const stamps = [raw.newestIssue?.nodes[0]?.updatedAt, raw.newestPr?.nodes[0]?.updatedAt]
      .map(toEpoch)
      .filter((v): v is number => v !== null);
    return {
      repo,
      canonical: raw.nameWithOwner ?? null,
      githubId: raw.databaseId ?? null,
      newest: stamps.length > 0 ? Math.max(...stamps) : null,
      openCount: (raw.openIssues?.totalCount ?? 0) + (raw.openPrsCount?.totalCount ?? 0),
      error: null,
    };
  });

  return { results, cost: res.rateLimit?.cost ?? 0, remaining: res.rateLimit?.remaining ?? null };
}
