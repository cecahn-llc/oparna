import { describe, expect, it } from 'vitest';

import { RECENT_WINDOW_S, isVisible } from './visibility';

const NOW = 1_800_000_000;
const DAY = 24 * 60 * 60;

describe('isVisible', () => {
  it('shows a repo with a commit this month', () => {
    expect(isVisible({ visibility: 'auto', lastCommitAt: NOW - 5 * DAY, openCount: 0 }, NOW)).toBe(true);
  });

  it('shows a repo exactly at the 60-day edge and hides it a second later', () => {
    const at = { visibility: 'auto' as const, openCount: 0 };
    expect(isVisible({ ...at, lastCommitAt: NOW - RECENT_WINDOW_S }, NOW)).toBe(true);
    expect(isVisible({ ...at, lastCommitAt: NOW - RECENT_WINDOW_S - 1 }, NOW)).toBe(false);
  });

  it('hides a stale repo with nothing open', () => {
    expect(isVisible({ visibility: 'auto', lastCommitAt: NOW - 90 * DAY, openCount: 0 }, NOW)).toBe(false);
  });

  it('shows a stale repo that has something open on GitHub', () => {
    expect(isVisible({ visibility: 'auto', lastCommitAt: NOW - 90 * DAY, openCount: 2 }, NOW)).toBe(true);
  });

  it('treats an unknown open count as nothing open', () => {
    expect(isVisible({ visibility: 'auto', lastCommitAt: NOW - 90 * DAY, openCount: null }, NOW)).toBe(false);
    expect(isVisible({ visibility: 'auto', lastCommitAt: null, openCount: null }, NOW)).toBe(false);
  });

  it('lets an override beat the automatic rule both ways', () => {
    expect(isVisible({ visibility: 'shown', lastCommitAt: null, openCount: null }, NOW)).toBe(true);
    expect(isVisible({ visibility: 'hidden', lastCommitAt: NOW, openCount: 9 }, NOW)).toBe(false);
  });
});
