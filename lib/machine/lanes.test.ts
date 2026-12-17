import { describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { prLookup, reapBlockedReason } = await import('./lanes');

/** A lane's PR is its own repo's PR for its branch — never a same-named branch elsewhere (#79 review). */
describe('prLookup', () => {
  const repos = [
    { repo: 'cecahn-llc/oparna', path: '/code/oparna' },
    { repo: 'acme/api', path: '/code/api' },
  ];
  const prs = [
    { repo: 'acme/api', headRefName: '70-mirror', number: 4, state: 'MERGED' },
    { repo: 'cecahn-llc/oparna', headRefName: '70-mirror', number: 81, state: 'OPEN' },
  ];

  it('matches on repo and branch', () => {
    const pr = prLookup(prs, repos);
    expect(pr('/code/oparna', '70-mirror')?.number).toBe(81);
    expect(pr('/code/api', '70-mirror')?.number).toBe(4);
  });

  it("never borrows another repo's merged PR, so Reap stays refused", () => {
    const pr = prLookup([prs[0]], repos);
    const own = pr('/code/oparna', '70-mirror');
    expect(own).toBeUndefined();
    const lane = {
      path: '/code/oparna-worktrees/70-mirror', repoRoot: '/code/oparna', repoName: 'oparna',
      branch: '70-mirror', issueNumber: 70, isWorktree: true, dirty: false, unpushed: 0,
      stranded: false, sessions: [], servers: [], pr: null, stopBlockedBy: null,
    };
    expect(reapBlockedReason(lane)).toBe('no pull request found for this branch');
  });

  it('treats a lane whose checkout no discovered repo owns as unknown', () => {
    expect(prLookup(prs, repos)('/somewhere/else', '70-mirror')).toBeUndefined();
  });

  it('prefers the open PR when a branch name was reused after a merge', () => {
    const pr = prLookup(
      [
        { repo: 'cecahn-llc/oparna', headRefName: 'b', number: 2, state: 'OPEN' },
        { repo: 'cecahn-llc/oparna', headRefName: 'b', number: 1, state: 'MERGED' },
      ],
      repos,
    );
    expect(pr('/code/oparna', 'b')?.number).toBe(2);
  });
});
