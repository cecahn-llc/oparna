import type { Freshness } from '@/lib/design';

/**
 * Turning mirror state into the header's freshness line.
 *
 * The number shown is the OLDEST successful repo poll, because a merged list is only as fresh as
 * its stalest source — showing the newest would be the flattering lie this treatment exists to
 * prevent.
 */

/** Quiet under two minutes; gains a glyph and weight past five. Constants, not settings. */
const STALE_AFTER = 5 * 60;

function ago(seconds: number): string {
  if (seconds < 60) return `${Math.max(seconds, 1)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function freshnessLabel(state: {
  oldestSuccessAt: number | null;
  anyFailing: boolean;
  neverSynced: boolean;
}): Freshness {
  if (state.neverSynced || state.oldestSuccessAt === null) {
    // Never read, or one repo has never succeeded. Either way we cannot claim a freshness.
    return { state: state.anyFailing ? 'failed' : 'stale', label: 'not synced yet' };
  }

  const age = Math.max(0, Math.floor(Date.now() / 1000) - state.oldestSuccessAt);
  const label = `as of ${ago(age)}`;

  if (state.anyFailing) return { state: 'failed', label };
  return { state: age > STALE_AFTER ? 'stale' : 'fresh', label };
}
