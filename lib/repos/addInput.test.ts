import { describe, expect, it } from 'vitest';

import { parseRepoInput, suggestFolder, validateFolder } from './addInput';

describe('parseRepoInput', () => {
  it.each([
    ['https://github.com/cecahn-llc/oparna', 'cecahn-llc/oparna'],
    ['https://github.com/cecahn-llc/oparna.git', 'cecahn-llc/oparna'],
    ['https://github.com/cecahn-llc/oparna/', 'cecahn-llc/oparna'],
    ['https://github.com/cecahn-llc/oparna/issues/3', 'cecahn-llc/oparna'],
    ['https://github.com/cecahn-llc/oparna/tree/main/lib', 'cecahn-llc/oparna'],
    ['https://github.com/cecahn-llc/oparna?tab=readme-ov-file#x', 'cecahn-llc/oparna'],
    ['https://www.github.com/o/r', 'o/r'],
    ['github.com/octocat/Hello-World', 'octocat/Hello-World'],
    ['github.com/octocat/Hello-World/pulls', 'octocat/Hello-World'],
    ['git@github.com:cecahn-llc/oparna.git', 'cecahn-llc/oparna'],
    ['ssh://git@github.com/o/r.git', 'o/r'],
    ['octocat/Hello-World', 'octocat/Hello-World'],
    ['  o/my_repo.js  ', 'o/my_repo.js'],
    ['o/r.git', 'o/r'],
  ])('%s → %s', (input, want) => {
    expect(parseRepoInput(input)).toBe(want);
  });

  it.each([
    '',
    'oparna',
    'https://gitlab.com/o/r',
    'gitlab.com/o/r',
    'git@gitlab.com:o/r.git',
    'https://github.com/octocat',
    'https://github.com/',
    'https://evil.com/github.com/o/r',
    'https://github.com.evil.com/o/r',
    'ftp://github.com/o/r',
    'o/r/extra',
    'o/..',
    'o r/x',
    '/Users/me/code/r',
  ])('rejects %j', (input) => {
    expect(parseRepoInput(input)).toBeNull();
  });
});

const HOME = '/Users/me';
const ROOTS = ['/Users/me/code'];

describe('suggestFolder', () => {
  it('picks the folder most of the owner’s repos live in', () => {
    const known = [
      { repo: 'cecahn-llc/oparna', path: '/Users/me/code/personal/oparna' },
      { repo: 'cecahn-llc/api', path: '/Users/me/code/personal/api' },
      { repo: 'cecahn-llc/odd', path: '/Users/me/code/odd' },
      { repo: 'octo-org/tools', path: '/Users/me/code/octo/tools' },
    ];
    expect(suggestFolder('cecahn-llc', known, ROOTS)).toBe('/Users/me/code/personal');
    expect(suggestFolder('CECAHN-LLC', known, ROOTS)).toBe('/Users/me/code/personal');
    expect(suggestFolder('octo-org', known, ROOTS)).toBe('/Users/me/code/octo');
  });

  it('falls back to the first scan root for an owner with nothing here', () => {
    expect(suggestFolder('octocat', [], ['/Users/me/code', '/Users/me/src'])).toBe('/Users/me/code');
  });

  it('ignores folders the form would refuse', () => {
    const known = [
      { repo: 'o/a', path: '/elsewhere/a' },
      { repo: 'o/b', path: '/elsewhere/b' },
      { repo: 'o/c', path: '/Users/me/code/x/c' },
    ];
    expect(suggestFolder('o', known, ROOTS)).toBe('/Users/me/code/x');
  });

  it('breaks a tie alphabetically', () => {
    const known = [
      { repo: 'o/a', path: '/Users/me/code/b/a' },
      { repo: 'o/c', path: '/Users/me/code/a/c' },
    ];
    expect(suggestFolder('o', known, ROOTS)).toBe('/Users/me/code/a');
  });
});

describe('validateFolder', () => {
  it.each([
    ['/Users/me/code', '/Users/me/code'],
    ['/Users/me/code/personal', '/Users/me/code/personal'],
    ['/Users/me/code/personal/', '/Users/me/code/personal'],
    ['~/code/personal', '/Users/me/code/personal'],
    ['/Users/me/code/a/b', '/Users/me/code/a/b'],
  ])('accepts %s', (input, folder) => {
    expect(validateFolder(input, ROOTS, HOME)).toEqual({ folder, error: null });
  });

  it.each([
    ['', /Choose/],
    ['code/personal', /absolute/],
    ['/Users/me/code/../secrets', /\.\./],
    ['~/code/../x', /\.\./],
    ['/Users/me/other', /inside/],
    ['/Users/me/codex', /inside/],
    ['/Users/me/code/a/b/c', /too deep/],
  ])('refuses %j', (input, why) => {
    const r = validateFolder(input, ROOTS, HOME);
    expect(r.folder).toBeNull();
    expect(r.error).toMatch(why);
  });
});
