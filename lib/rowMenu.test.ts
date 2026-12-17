import { describe, expect, it } from 'vitest';

import { itemStateOf } from './design';
import { menuGroups, type MenuInput } from './rowMenu';

const OPEN_ISSUE: MenuInput = {
  state: 'OPEN',
  closable: true,
  url: 'https://github.com/cecahn-llc/oparna/issues/1',
};

describe('itemStateOf', () => {
  it('reads an open issue as open', () => {
    expect(itemStateOf({ state: 'OPEN', kind: 'Issue' })).toBe('open');
  });

  it('reads closed-as-completed as done, and a closed issue with no reason as done', () => {
    expect(itemStateOf({ state: 'CLOSED', stateReason: 'COMPLETED', kind: 'Issue' })).toBe('done');
    expect(itemStateOf({ state: 'CLOSED', stateReason: null, kind: 'Issue' })).toBe('done');
  });

  it('reads closed-as-not-planned as not planned', () => {
    expect(itemStateOf({ state: 'CLOSED', stateReason: 'NOT_PLANNED', kind: 'Issue' })).toBe(
      'not_planned',
    );
  });

  it('tells a merged PR from a closed-unmerged one', () => {
    expect(itemStateOf({ state: 'MERGED', kind: 'PullRequest' })).toBe('merged');
    expect(itemStateOf({ state: 'CLOSED', kind: 'PullRequest' })).toBe('closed');
  });

  it('marks an open draft PR as draft', () => {
    expect(itemStateOf({ state: 'OPEN', kind: 'PullRequest', isDraft: true })).toBe('draft');
  });
});

describe('menuGroups', () => {
  it('offers Close on an open issue and Reopen on a closed one', () => {
    expect(menuGroups(OPEN_ISSUE).state).toBe('close');
    expect(menuGroups({ ...OPEN_ISSUE, state: 'CLOSED' }).state).toBe('reopen');
  });

  it('offers no Close or Reopen for a PR, but still the way out', () => {
    const pr: MenuInput = { ...OPEN_ISSUE, closable: false };
    expect(menuGroups(pr)).toMatchObject({ state: null, github: OPEN_ISSUE.url });
  });

  it('offers Later and Discuss with their checked state, and never In progress (#72)', () => {
    expect(menuGroups({ ...OPEN_ISSUE, tags: ['in-progress', 'discuss'] }).tags).toEqual([
      { tag: 'later', on: false },
      { tag: 'discuss', on: true },
    ]);
  });

  it('offers no GitHub link without a URL', () => {
    expect(menuGroups({ ...OPEN_ISSUE, url: null }).github).toBeNull();
  });
});
