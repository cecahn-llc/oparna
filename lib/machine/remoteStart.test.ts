import { describe, expect, it } from 'vitest';

import {
  buildStartRows,
  displayNames,
  findStartRow,
  folderKey,
  listableFolders,
  resolveWorktreeHome,
  sessionBase,
  sessionLink,
  worktreeLinks,
  DEFAULT_WORKTREE_LINKS,
  type StartCandidate,
} from './remoteStart';

describe('displayNames', () => {
  it('shows the short name, and owner/name only where two repos share one', () => {
    const names = displayNames(['cecahn-llc/oparna', 'acme/site', 'other/site']);
    expect(names.get('cecahn-llc/oparna')).toBe('oparna');
    expect(names.get('acme/site')).toBe('acme/site');
    expect(names.get('other/site')).toBe('other/site');
  });
});

describe('buildStartRows', () => {
  const c = (repo: string, lastCommitAt: number | null = null): StartCandidate => ({
    repo,
    path: `/code/${repo.split('/')[1]}`,
    lastCommitAt,
  });

  it('puts the most recently started first, then the never-started by last commit', () => {
    const rows = buildStartRows(
      [c('o/zeta', 50), c('o/alpha', 10), c('o/oparna'), c('o/relay'), c('o/beta', 90), c('o/gamma')],
      new Map([
        ['o/relay', 100],
        ['o/oparna', 300],
        ['o/zeta', 200],
      ]),
    );
    expect(rows.map((r) => r.name)).toEqual(['oparna', 'zeta', 'relay', 'beta', 'alpha', 'gamma']);
    expect(rows.find((r) => r.name === 'alpha')?.lastStart).toBeNull();
  });

  it('ignores starts for repos that are not listed', () => {
    const rows = buildStartRows([c('o/oparna')], new Map([['o/gone', 999]]));
    expect(rows.map((r) => r.repo)).toEqual(['o/oparna']);
  });
});

describe('findStartRow', () => {
  const rows = buildStartRows(
    [{ repo: 'acme/unregistered', path: '/code/unregistered', lastCommitAt: 1 }],
    new Map(),
  );

  it('finds a listed repo', () => {
    expect(findStartRow(rows, 'acme/unregistered')?.path).toBe('/code/unregistered');
  });

  it('refuses a crafted post naming a repo oparna did not discover', () => {
    expect(findStartRow(rows, 'evil/repo')).toBeNull();
    expect(findStartRow(rows, '/etc')).toBeNull();
    expect(findStartRow(rows, 'unregistered')).toBeNull();
    expect(findStartRow(rows, '')).toBeNull();
    expect(findStartRow(rows, undefined)).toBeNull();
    expect(findStartRow(rows, ['acme/unregistered'])).toBeNull();
  });
});

describe('resolveWorktreeHome', () => {
  it('puts worktrees in the <checkout>-worktrees sibling, trailing slash or not', () => {
    expect(resolveWorktreeHome('/code/acme/app/', ['.env'])).toEqual({ parent: '/code/acme/app-worktrees', links: ['.env'] });
    expect(resolveWorktreeHome('/code/acme/app', []).parent).toBe('/code/acme/app-worktrees');
  });
});

describe('worktreeLinks (#90)', () => {
  it('defaults to the conventional untracked files when OPARNA_WORKTREE_LINKS is unset', () => {
    expect(worktreeLinks(undefined)).toEqual(DEFAULT_WORKTREE_LINKS);
    expect(DEFAULT_WORKTREE_LINKS).toEqual(['.env', '.env.local', '.dev.vars', '.mcp.json', '.secrets']);
  });

  it('takes the setting at its word, comma-separated', () => {
    expect(worktreeLinks('.env')).toEqual(['.env']);
    expect(worktreeLinks(' .env , config/a.json ,')).toEqual(['.env', 'config/a.json']);
  });

  it('links nothing when the setting is set but empty', () => {
    expect(worktreeLinks('')).toEqual([]);
  });

  it('never links out of the checkout', () => {
    expect(worktreeLinks('.env,../secrets,/etc/passwd,config/a.json')).toEqual(['.env', 'config/a.json']);
  });
});

describe('sessionLink', () => {
  it('passes only a claude.ai https link', () => {
    expect(sessionLink('https://claude.ai/code/session_abc')).toBe('https://claude.ai/code/session_abc');
    expect(sessionLink('javascript:alert(1)')).toBeNull();
    expect(sessionLink('https://claude.ai.evil.example/')).toBeNull();
    expect(sessionLink(undefined)).toBeNull();
  });
});

describe('folders (#85)', () => {
  const HOME = '/Users/me';
  const folder = (path: string, lastCommitAt: number | null = null): StartCandidate => ({
    repo: folderKey(path),
    kind: 'folder',
    path,
    lastCommitAt,
  });

  it('lists folders among repos, ordered by last start like any row', () => {
    const rows = buildStartRows(
      [
        { repo: 'me/oparna', path: '/Users/me/code/oparna', lastCommitAt: 500 },
        folder('/Users/me/notes/Writing'),
      ],
      new Map([[folderKey('/Users/me/notes/Writing'), 2_000]]),
      HOME,
    );
    expect(rows.map((r) => [r.name, r.kind])).toEqual([
      ['Writing', 'folder'],
      ['oparna', 'repo'],
    ]);
  });

  it('shows a ~ path when two folders share a name, and leaves a same-named repo alone', () => {
    const rows = buildStartRows(
      [folder('/Users/me/a/notes'), folder('/Users/me/b/notes'), { repo: 'me/notes', path: '/Users/me/code/notes', lastCommitAt: null }],
      new Map(),
      HOME,
    );
    expect(rows.map((r) => r.name).sort()).toEqual(['notes', '~/a/notes', '~/b/notes']);
  });

  it('drops a folder that is gone, or that is a discovered repo’s checkout', () => {
    const isDir = (p: string) => p !== '/Users/me/gone';
    expect(
      listableFolders(['/Users/me/notes', '/Users/me/gone', '/Users/me/code/oparna/'], ['/Users/me/code/oparna'], {
        isDir,
        home: '/Users/me',
      }),
    ).toEqual(['/Users/me/notes']);
  });

  it('compares real paths on both sides, so a hidden repo under a symlink stays hidden (#89)', () => {
    // ~/code -> ~/Projects. One folder row stored as typed (before #89), one stored resolved.
    const real = (p: string) => p.replace('/Users/me/code/', '/Users/me/Projects/');
    const dirs = (p: string) => p !== '/gone';
    expect(
      listableFolders(['/Users/me/code/acme', '/Users/me/Projects/acme', '/Users/me/Projects/other'], ['/Users/me/code/acme'], {
        isDir: dirs,
        home: '/Users/me',
        real: (p) => (p.startsWith('/Users/me/code/') ? real(p) : p),
      }),
    ).toEqual(['/Users/me/Projects/other']);
  });

  it('drops a stored folder whose real path leads out of home, as an old row might (#89)', () => {
    const real = (p: string) => (p === '/Users/me/escape' ? '/' : p);
    expect(
      listableFolders(['/Users/me/escape', '/Users/me/notes'], [], { isDir: () => true, home: '/Users/me', real }),
    ).toEqual(['/Users/me/notes']);
  });

  it('refuses a folder key that is not listed', () => {
    const rows = buildStartRows([folder('/Users/me/notes')], new Map(), HOME);
    expect(findStartRow(rows, folderKey('/Users/me/notes'))?.kind).toBe('folder');
    expect(findStartRow(rows, folderKey('/etc'))).toBeNull();
    expect(findStartRow(rows, '/Users/me/notes')).toBeNull();
  });

  it('names a folder’s session after the folder', () => {
    expect(sessionBase({ kind: 'folder', repo: folderKey('/Users/me/notes/Writing'), path: '/Users/me/notes/Writing' })).toBe('Writing');
    expect(sessionBase({ kind: 'repo', repo: 'me/oparna', path: '/x' })).toBe('oparna');
  });
});
