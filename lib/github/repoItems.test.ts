import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({
  graphqlPartial: vi.fn(),
  GitHubError: class extends Error {},
}));

import { graphqlPartial } from './client';
import {
  buildBatchQuery,
  buildPageQuery,
  buildProbeQuery,
  probeRepos,
  errorsByAlias,
  fetchRepoBatch,
  mapNode,
  needsMore,
  type RawPage,
} from './repoItems';

const mockGql = vi.mocked(graphqlPartial);
const SINCE = 1_800_000_000;
const at = (offset: number) => new Date((SINCE + offset) * 1000).toISOString();

describe('buildBatchQuery', () => {
  it('aliases each repo and passes owner, name and since as variables', () => {
    const { query, variables } = buildBatchQuery([
      { repo: 'cecahn-llc/oparna', since: SINCE, full: false },
      { repo: 'octo-org/tools', since: SINCE, full: true },
    ]);
    expect(variables).toEqual({
      o0: 'cecahn-llc',
      n0: 'oparna',
      s0: '2027-01-15T08:00:00.000Z',
      o1: 'octo-org',
      n1: 'tools',
      s1: '2027-01-15T08:00:00.000Z',
    });
    // Shape, not the fragments: which connections each alias asks for.
    const shape = query
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^(query|rateLimit|r\d|openIssues|openPrsCount|issues|pullRequests|open:|openPrs:)/.test(l))
      .map((l) => l.replace(/\{ pageInfo.*$/, '').replace(/ \{$/, '').trim());
    expect(shape).toMatchInlineSnapshot(`
      [
        "query RepoBatch($o0: String!, $n0: String!, $s0: DateTime!, $o1: String!, $n1: String!, $s1: DateTime!)",
        "rateLimit { cost remaining limit }",
        "r0: repository(owner: $o0, name: $n0)",
        "openIssues: issues(states: OPEN) { totalCount }",
        "openPrsCount: pullRequests(states: OPEN) { totalCount }",
        "issues(first: 50, orderBy: {field: UPDATED_AT, direction: DESC}, filterBy: {since: $s0})",
        "pullRequests(first: 50, orderBy: {field: UPDATED_AT, direction: DESC})",
        "r1: repository(owner: $o1, name: $n1)",
        "openIssues: issues(states: OPEN) { totalCount }",
        "openPrsCount: pullRequests(states: OPEN) { totalCount }",
        "issues(first: 50, orderBy: {field: UPDATED_AT, direction: DESC}, filterBy: {since: $s1})",
        "pullRequests(first: 50, orderBy: {field: UPDATED_AT, direction: DESC})",
        "open: issues(first: 100, states: OPEN, orderBy: {field: UPDATED_AT, direction: DESC})",
        "openPrs: pullRequests(first: 100, states: OPEN, orderBy: {field: UPDATED_AT, direction: DESC})",
      ]
    `);
    for (const f of ['labels(first: 20)', 'closedAt', 'mergedAt', 'isDraft', 'headRefName', 'closingIssuesReferences(first: 5)']) {
      expect(query).toContain(f);
    }
  });

  it('refuses an empty batch or one over ten', () => {
    expect(() => buildBatchQuery([])).toThrow();
    const eleven = Array.from({ length: 11 }, (_, i) => ({ repo: `a/r${i}`, since: 0, full: false }));
    expect(() => buildBatchQuery(eleven)).toThrow();
  });
});

describe('buildPageQuery', () => {
  it('carries the cursor, and the since filter only for issues', () => {
    const issues = buildPageQuery('a/b', 'issues', 'C1', SINCE);
    expect(issues.query).toContain('after: $after, filterBy: {since: $s}');
    expect(issues.variables).toMatchObject({ o: 'a', n: 'b', after: 'C1' });
    const prs = buildPageQuery('a/b', 'openPrs', 'C2', SINCE);
    expect(prs.query).toContain('openPrs: pullRequests(first: 100, states: OPEN');
    expect(prs.variables.s).toBeUndefined();
  });
});

describe('mapNode', () => {
  it('maps a pull request with its branch, merge, draft and closing refs', () => {
    const pr = mapNode(
      {
        __typename: 'PullRequest',
        id: 'PR_1',
        number: 80,
        title: 'Mirror',
        state: 'MERGED',
        url: 'u',
        updatedAt: at(0),
        closedAt: at(0),
        mergedAt: at(0),
        isDraft: false,
        headRefName: '79-repos-not-boards',
        author: { login: 'dk', avatarUrl: 'a' },
        repository: { nameWithOwner: 'cecahn-llc/oparna' },
        assignees: { nodes: [{ login: 'dk', name: null, avatarUrl: 'a' }] },
        labels: { nodes: [{ name: 'later' }] },
        closingIssuesReferences: {
          nodes: [{ number: 70, repository: { nameWithOwner: 'cecahn-llc/oparna' } }],
        },
      },
      'x/y',
    );
    expect(pr).toMatchObject({
      kind: 'PullRequest',
      repo: 'cecahn-llc/oparna',
      headRefName: '79-repos-not-boards',
      authorAvatarUrl: 'a',
      mergedAt: SINCE,
      closingRefs: ['cecahn-llc/oparna#70'],
      labels: ['later'],
    });
  });

  it('maps an issue with its parent and sub-issue counts, and no author picture', () => {
    const issue = mapNode(
      {
        __typename: 'Issue',
        id: 'I_1',
        number: 3,
        title: 'Child',
        state: 'CLOSED',
        stateReason: 'NOT_PLANNED',
        updatedAt: at(5),
        closedAt: at(5),
        author: { login: 'dk', avatarUrl: 'a' },
        parent: { id: 'I_0' },
        subIssuesSummary: { total: 2, completed: 1 },
      },
      'cecahn-llc/oparna',
    );
    expect(issue).toMatchObject({
      kind: 'Issue',
      repo: 'cecahn-llc/oparna',
      stateReason: 'NOT_PLANNED',
      closedAt: SINCE + 5,
      parentNodeId: 'I_0',
      subIssuesTotal: 2,
      subIssuesCompleted: 1,
      authorAvatarUrl: null,
      headRefName: null,
      closingRefs: [],
    });
  });

  it('drops a null or unknown node', () => {
    expect(mapNode(null, 'a/b')).toBeNull();
    expect(mapNode({ __typename: 'DraftIssue', id: 'D' }, 'a/b')).toBeNull();
  });
});

describe('needsMore', () => {
  const page = (updated: number, hasNextPage = true): RawPage => ({
    pageInfo: { hasNextPage, endCursor: 'c' },
    nodes: [{ __typename: 'PullRequest', id: 'p', updatedAt: at(updated) }],
  });

  it('pages PRs only while the oldest is still inside the window', () => {
    expect(needsMore('pullRequests', page(10), SINCE)).toBe(true);
    expect(needsMore('pullRequests', page(-10), SINCE)).toBe(false);
  });

  it('follows the cursor for since-filtered issues and the open sets', () => {
    expect(needsMore('issues', page(-10), SINCE)).toBe(true);
    expect(needsMore('open', page(-10), SINCE)).toBe(true);
    expect(needsMore('open', page(-10, false), SINCE)).toBe(false);
  });
});

describe('errorsByAlias', () => {
  it('blames the alias at the head of each path', () => {
    const m = errorsByAlias([
      { path: ['r3'], type: 'NOT_FOUND', message: 'Could not resolve' },
      { path: ['r3', 'issues'], type: 'NOT_FOUND', message: 'second' },
      { path: ['rateLimit'], type: null, message: 'ignored' },
    ], { r3: null });
    expect([...m.entries()]).toEqual([[3, 'NOT_FOUND: Could not resolve']]);
  });

  it('does not blame the repo for a nested error when its data came back', () => {
    const m = errorsByAlias(
      [{ path: ['r0', 'pullRequests', 'nodes', 0, 'closingIssuesReferences'], type: 'FORBIDDEN', message: 'no' }],
      { r0: { openIssues: { totalCount: 1 } } },
    );
    expect(m.size).toBe(0);
  });
});

describe('fetchRepoBatch', () => {
  beforeEach(() => mockGql.mockReset());

  const node = (id: string, updated: number, typename = 'Issue') => ({
    __typename: typename,
    id,
    number: 1,
    title: id,
    state: 'OPEN',
    updatedAt: at(updated),
  });
  const pg = (nodes: unknown[], hasNextPage = false, endCursor: string | null = null) => ({
    pageInfo: { hasNextPage, endCursor },
    nodes,
  });

  it("stores the rest of a batch when one repo is NOT_FOUND, and pages an overflowing repo alone", async () => {
    mockGql
      .mockResolvedValueOnce({
        data: {
          rateLimit: { cost: 4, remaining: 4990, limit: 5000 },
          r0: {
            openIssues: { totalCount: 2 },
            openPrsCount: { totalCount: 1 },
            issues: pg([node('I_a', 10)]),
            // Full page, oldest still inside the window → page this repo on its own.
            pullRequests: pg([node('PR_a', 20, 'PullRequest')], true, 'CUR'),
          },
          r1: null,
        },
        rateLimit: { cost: 4, remaining: 4990, limit: 5000 },
        errors: [{ path: ['r1'], type: 'NOT_FOUND', message: 'Could not resolve to a Repository' }],
      } as never)
      .mockResolvedValueOnce({
        data: {
          r0: {
            pullRequests: pg([node('PR_b', 5, 'PullRequest'), node('PR_old', -50, 'PullRequest')], true, 'CUR2'),
          },
        },
        rateLimit: { cost: 1, remaining: 4989, limit: 5000 },
        errors: [],
      } as never);

    const out = await fetchRepoBatch([
      { repo: 'cecahn-llc/oparna', since: SINCE, full: false },
      { repo: 'cecahn-llc/gone', since: SINCE, full: false },
    ]);

    expect(out.requests).toBe(2);
    expect(out.cost).toBe(5);
    const [ok, gone] = out.repos;
    expect(gone.error).toBe('NOT_FOUND: Could not resolve to a Repository');
    expect(ok.error).toBeNull();
    expect(ok.openCount).toBe(3);
    // The PR older than the window is dropped, and paging stops at it.
    expect([...ok.items.keys()].sort()).toEqual(['I_a', 'PR_a', 'PR_b']);
    expect(ok.openSeen).toBeNull(); // incremental passes never claim an open set
  });

  it('keeps a repo whose data came back with a nested error (#79 review)', async () => {
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'cecahn-llc/oparna',
          openIssues: { totalCount: 0 },
          openPrsCount: { totalCount: 1 },
          issues: pg([]),
          pullRequests: pg([{ ...node('PR_a', 5, 'PullRequest'), closingIssuesReferences: null }]),
        },
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [
        {
          path: ['r0', 'pullRequests', 'nodes', 0, 'closingIssuesReferences'],
          type: 'FORBIDDEN',
          message: 'Resource not accessible',
        },
      ],
    } as never);
    const [r] = (await fetchRepoBatch([{ repo: 'cecahn-llc/oparna', since: SINCE, full: false }])).repos;
    expect(r.error).toBeNull();
    expect([...r.items.keys()]).toEqual(['PR_a']);
    expect(r.items.get('PR_a')?.closingRefs).toEqual([]);
  });

  it("reports GitHub's name for a repo read under another spelling", async () => {
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          nameWithOwner: 'cecahn-llc/oparna',
          openIssues: { totalCount: 0 },
          openPrsCount: { totalCount: 0 },
          issues: pg([]),
          pullRequests: pg([]),
        },
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [],
    } as never);
    const [r] = (await fetchRepoBatch([{ repo: 'alice/Widgets', since: SINCE, full: false }])).repos;
    expect(r.repo).toBe('alice/Widgets');
    expect(r.canonical).toBe('cecahn-llc/oparna');
    expect(buildBatchQuery([{ repo: 'a/b', since: SINCE, full: false }]).query).toContain('nameWithOwner');
  });

  it('flags a full pass whose open set could not be read to the end', async () => {
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          openIssues: { totalCount: 1 },
          openPrsCount: { totalCount: 0 },
          issues: pg([]),
          pullRequests: pg([]),
          open: pg([node('I_old', -999)]),
          // openPrs missing: the open set is incomplete.
        },
      },
      rateLimit: { cost: 2, remaining: 1, limit: 5000 },
      errors: [],
    } as never);
    const [r] = (await fetchRepoBatch([{ repo: 'a/b', since: SINCE, full: true }])).repos;
    expect(r.error).toBeNull();
    expect(r.openSeen).toBeNull();
    expect(r.openIncomplete).toBe(true);
  });

  it('claims a complete open set only on a full pass that read it to the end', async () => {
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          openIssues: { totalCount: 1 },
          openPrsCount: { totalCount: 1 },
          issues: pg([]),
          pullRequests: pg([]),
          open: pg([node('I_old', -999)]),
          openPrs: pg([node('PR_open', -999, 'PullRequest')]),
        },
      },
      rateLimit: { cost: 2, remaining: 1, limit: 5000 },
      errors: [],
    } as never);

    const [r] = (await fetchRepoBatch([{ repo: 'a/b', since: SINCE, full: true }])).repos;
    expect([...(r.openSeen ?? [])].sort()).toEqual(['I_old', 'PR_open']);
    expect(r.items.size).toBe(2);
  });
});

describe('the change probe', () => {
  beforeEach(() => mockGql.mockReset());

  it('asks each repo only for its newest issue and PR and the open totals', () => {
    const { query, variables } = buildProbeQuery(['a/b', 'c/d']);
    expect(variables).toEqual({ o0: 'a', n0: 'b', o1: 'c', n1: 'd' });
    expect(query).toContain('newestIssue: issues(first: 1, orderBy: {field: UPDATED_AT, direction: DESC})');
    expect(query).toContain('newestPr: pullRequests(first: 1, orderBy: {field: UPDATED_AT, direction: DESC})');
    expect(query).not.toContain('assignees');
    expect(() => buildProbeQuery(Array.from({ length: 51 }, (_, i) => `a/r${i}`))).toThrow();
  });

  it('reports the newest stamp across issues and PRs, and blames a missing repo alone', async () => {
    mockGql.mockResolvedValueOnce({
      data: {
        r0: {
          openIssues: { totalCount: 2 },
          openPrsCount: { totalCount: 1 },
          newestIssue: { nodes: [{ updatedAt: at(-5) }] },
          newestPr: { nodes: [{ updatedAt: at(7) }] },
        },
        r1: null,
      },
      rateLimit: { cost: 1, remaining: 4999, limit: 5000 },
      errors: [{ path: ['r1'], type: 'NOT_FOUND', message: 'gone' }],
    } as never);
    const { results, cost } = await probeRepos(['a/b', 'a/gone']);
    expect(cost).toBe(1);
    expect(results).toEqual([
      { repo: 'a/b', canonical: null, githubId: null, newest: SINCE + 7, openCount: 3, error: null },
      { repo: 'a/gone', canonical: null, githubId: null, newest: null, openCount: null, error: 'NOT_FOUND: gone' },
    ]);
  });
});
