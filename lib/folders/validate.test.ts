import { describe, expect, it } from 'vitest';

import { checkFolder, type FolderDeps } from './validate';

const HOME = '/Users/me';
const fs: Record<string, 'dir' | 'file'> = {
  '/Users/me/code/notes': 'dir',
  '/Users/me/code/notes/Writing': 'dir',
  '/Users/me/code/readme.md': 'file',
  '/opt/elsewhere': 'dir',
};
const deps = (existing: string[] = []): FolderDeps => ({ home: HOME, kind: (p) => fs[p] ?? null, existing });

describe('checkFolder', () => {
  it('accepts an absolute folder inside home, normalised', () => {
    expect(checkFolder('/Users/me/code/notes/Writing/', deps())).toEqual({ ok: true, path: '/Users/me/code/notes/Writing' });
    expect(checkFolder('  /Users/me/code/x/../notes  ', deps())).toEqual({ ok: true, path: '/Users/me/code/notes' });
  });

  it('expands ~/', () => {
    expect(checkFolder('~/code/notes', deps())).toEqual({ ok: true, path: '/Users/me/code/notes' });
  });

  it('refuses an empty or non-string input', () => {
    expect(checkFolder('', deps()).ok).toBe(false);
    expect(checkFolder(undefined, deps()).ok).toBe(false);
  });

  it('refuses a relative path', () => {
    const r = checkFolder('code/notes', deps());
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('full path') });
  });

  it('refuses anything outside home, including home itself and a ../ escape', () => {
    expect(checkFolder('/opt/elsewhere', deps())).toMatchObject({ ok: false, error: expect.stringContaining('outside') });
    expect(checkFolder('~', deps())).toMatchObject({ ok: false, error: expect.stringContaining('home itself') });
    expect(checkFolder('~/../../opt/elsewhere', deps())).toMatchObject({ ok: false, error: expect.stringContaining('outside') });
    // A sibling whose name merely starts with the home path is not inside it.
    expect(checkFolder('/Users/meander', deps())).toMatchObject({ ok: false, error: expect.stringContaining('outside') });
  });

  it('refuses a path that does not exist, with the path in ~ form', () => {
    expect(checkFolder('/Users/me/gone', deps())).toEqual({ ok: false, error: '~/gone doesn’t exist.' });
  });

  it('refuses a file', () => {
    expect(checkFolder('/Users/me/code/readme.md', deps())).toMatchObject({ ok: false, error: expect.stringContaining('is a file') });
  });

  it('refuses a duplicate, however it was typed', () => {
    expect(checkFolder('~/code/notes/', deps(['/Users/me/code/notes']))).toMatchObject({
      ok: false,
      error: expect.stringContaining('already on the list'),
    });
  });

  describe('symlinks (#89)', () => {
    // ~/escape → /etc, ~/notes-link → ~/Documents/notes
    const links: Record<string, string> = {
      '/Users/me/escape': '/etc',
      '/Users/me/notes-link': '/Users/me/Documents/notes',
    };
    const real = (p: string) => links[p] ?? (fs[p] || p === HOME ? p : null);
    const withLinks = (): FolderDeps => ({
      ...deps(),
      kind: (p) => ({ ...fs, '/etc': 'dir', '/Users/me/Documents/notes': 'dir' } as Record<string, 'dir' | 'file'>)[p] ?? null,
      realpath: real,
    });

    it('refuses a symlink in home that points outside it', () => {
      expect(checkFolder('~/escape', withLinks())).toMatchObject({ ok: false, error: expect.stringContaining('outside') });
    });

    it('accepts a symlink to a folder inside home, stored as the real path', () => {
      expect(checkFolder('~/notes-link', withLinks())).toEqual({ ok: true, path: '/Users/me/Documents/notes' });
    });

    it('accepts an ordinary folder exactly as before', () => {
      expect(checkFolder('~/code/notes', withLinks())).toEqual({ ok: true, path: '/Users/me/code/notes' });
    });

    it('still says a missing folder does not exist', () => {
      expect(checkFolder('~/gone', withLinks())).toEqual({ ok: false, error: '~/gone doesn’t exist.' });
    });
  });
});
