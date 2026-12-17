import { describe, expect, it } from 'vitest';

import { VIEW_REFRESH_DEBOUNCE_SECONDS, skipsAsRecentlyPolled } from './poll';

const NOW = 1_800_000_000;

/**
 * #28's awkward criterion is "ask twice in quick succession and the second is honoured", and the
 * thing that could break it is the debounce that already existed.
 *
 * The asymmetry is the design: a page LOAD that re-polls a board it polled seconds ago spends rate
 * budget to learn nothing, so it skips. A PERSON who tapped refresh has explicitly chosen
 * correctness over cost, so nothing may skip on their behalf — an app that silently ignores a
 * deliberate request is worse than a slow one.
 *
 * That is enforced structurally rather than by a flag: the debounce lives in `refreshForView` and
 * the manual path does not go through it. `refreshNow` runs `reconcileAll`, which walks every
 * connection unconditionally and never consults these. So what is asserted here is the rule itself,
 * and the fact that it is a rule about page loads specifically.
 */
describe('the page-load debounce', () => {
  it('skips a board polled moments ago, because a reload is not a change', () => {
    expect(skipsAsRecentlyPolled(NOW - 1, NOW)).toBe(true);
    expect(skipsAsRecentlyPolled(NOW - 19, NOW)).toBe(true);
  });

  it('stops skipping once the window has passed', () => {
    expect(skipsAsRecentlyPolled(NOW - VIEW_REFRESH_DEBOUNCE_SECONDS, NOW)).toBe(false);
    expect(skipsAsRecentlyPolled(NOW - 60, NOW)).toBe(false);
  });

  it('never skips a board that has never been attempted', () => {
    // A board with no recorded attempt is the first-run case, which is the one time a poll is
    // guaranteed to be worth making.
    expect(skipsAsRecentlyPolled(null, NOW)).toBe(false);
    expect(skipsAsRecentlyPolled(undefined, NOW)).toBe(false);
    expect(skipsAsRecentlyPolled(0, NOW)).toBe(false);
  });

  it('is short enough to be about reloads rather than about cadence', () => {
    // If this ever grew towards the polling intervals it would stop being a de-duplication of
    // near-simultaneous renders and start being a second, hidden schedule.
    expect(VIEW_REFRESH_DEBOUNCE_SECONDS).toBeLessThan(60);
  });
});
