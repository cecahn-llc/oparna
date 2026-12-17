import { describe, expect, it } from 'vitest';

import { matchQuery, visibleIds, type SearchRow } from './search';

const row = {
  title: 'Add a search box to Issues',
  number: 73,
  repo: 'cecahn-llc/oparna',
};

describe('matchQuery', () => {
  it('matches everything on an empty or blank query', () => {
    expect(matchQuery(row, '')).toBe(true);
    expect(matchQuery(row, '   ')).toBe(true);
    expect(matchQuery(row, null)).toBe(true);
    expect(matchQuery(row, undefined)).toBe(true);
  });

  it('is case-insensitive and trims', () => {
    expect(matchQuery(row, '  SEARCH  ')).toBe(true);
    expect(matchQuery(row, 'Box')).toBe(true);
  });

  it('needs every term, each in the title or the repo', () => {
    expect(matchQuery(row, 'search oparna')).toBe(true);
    expect(matchQuery(row, 'search   issues')).toBe(true);
    expect(matchQuery(row, 'search missing')).toBe(false);
  });

  it('matches the repo by owner/name, short name or owner', () => {
    expect(matchQuery(row, 'cecahn-llc/oparna')).toBe(true);
    expect(matchQuery(row, 'oparna')).toBe(true);
    expect(matchQuery(row, 'cecahn')).toBe(true);
  });

  it('matches #n by number exactly, and only by number', () => {
    expect(matchQuery(row, '#73')).toBe(true);
    expect(matchQuery(row, '#7')).toBe(false);
    expect(matchQuery(row, '#730')).toBe(false);
    expect(matchQuery({ ...row, title: 'Fix #73 crash', number: 5 }, '#73')).toBe(false);
    expect(matchQuery({ title: 'no number' }, '#1')).toBe(false);
  });

  it('matches a bare number by number, or as text', () => {
    expect(matchQuery(row, '73')).toBe(true);
    expect(matchQuery(row, '7')).toBe(false);
    expect(matchQuery({ ...row, title: 'Plan for 2027', number: 1 }, '2027')).toBe(true);
  });

  it('works on a row with only a title (Remote Start)', () => {
    expect(matchQuery({ title: 'circleback' }, 'circle')).toBe(true);
    expect(matchQuery({ title: 'circleback' }, 'oparna')).toBe(false);
  });
});

describe('visibleIds', () => {
  const rows: SearchRow[] = [
    {
      id: 'p',
      title: 'Parent sprint',
      number: 1,
      repo: 'o/a',
      children: [
        { id: 'c1', title: 'Child alpha', number: 2, repo: 'o/a' },
        { id: 'c2', title: 'Child beta', number: 3, repo: 'o/a' },
      ],
    },
    { id: 'x', title: 'Other thing', number: 4, repo: 'o/b' },
  ];

  it('keeps everything for an empty query', () => {
    const v = visibleIds(rows, '');
    expect([...v.ids].sort()).toEqual(['c1', 'c2', 'p', 'x']);
    expect(v.count).toBe(2);
  });

  it('keeps a parent for a matching child, with only the matching children', () => {
    const v = visibleIds(rows, 'beta');
    expect([...v.ids].sort()).toEqual(['c2', 'p']);
    expect(v.count).toBe(1);
  });

  it('keeps every child of a parent that matched itself', () => {
    const v = visibleIds(rows, 'sprint');
    expect([...v.ids].sort()).toEqual(['c1', 'c2', 'p']);
  });

  it('counts nothing when nothing matches', () => {
    expect(visibleIds(rows, 'zzz')).toEqual({ ids: new Set(), count: 0 });
  });
});
