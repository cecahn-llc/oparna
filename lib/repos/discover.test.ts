import { homedir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { dedupe, scanRoots } = await import('./discover');

describe('scanRoots', () => {
  it('defaults to ~/code', () => {
    expect(scanRoots(undefined)).toEqual([join(homedir(), 'code')]);
    expect(scanRoots('  ')).toEqual([join(homedir(), 'code')]);
  });

  it('splits on colons and expands ~', () => {
    expect(scanRoots('~/code:/srv/repos:~')).toEqual([join(homedir(), 'code'), '/srv/repos', homedir()]);
  });
});

describe('dedupe', () => {
  const base = { lastCommitAt: 100 };

  it('keeps one row when worktrees resolved to the same checkout', () => {
    const out = dedupe([
      { ...base, repo: 'o/r', path: '/c/r' },
      { ...base, repo: 'o/r', path: '/c/r' },
    ]);
    expect(out).toEqual([{ ...base, repo: 'o/r', path: '/c/r' }]);
  });

  it('prefers the clone with the newer commit, matching names case-insensitively', () => {
    const out = dedupe([
      { ...base, repo: 'O/R', path: '/a/r', lastCommitAt: 1 },
      { ...base, repo: 'o/r', path: '/b/r', lastCommitAt: 2 },
    ]);
    expect(out.map((c) => c.path)).toEqual(['/b/r']);
  });
});
