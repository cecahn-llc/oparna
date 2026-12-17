import 'server-only';

import { probe, type ProbeResult } from './github/probe';

/**
 * Boot health, and why it is surfaced rather than thrown.
 *
 * #3 requires that a missing or under-scoped credential "fails with a message naming what's
 * missing — not with an empty screen later". The scaffold satisfied that with a boot page; #8
 * replaced that page with a redirect to the list, which silently removed the only place the
 * problem was visible. A bad token now produces an empty list and no explanation, which is exactly
 * the failure mode the criterion exists to prevent.
 *
 * Throwing at startup would satisfy the letter of it, but the app runs under launchd with
 * `KeepAlive`, so a throw becomes a crash-loop that is *less* legible than a running app saying
 * what is wrong. So: probe once at boot, keep the result, and let the surface render it.
 */

type Health = {
  checkedAt: number;
  result: ProbeResult | null;
  /** Set when the probe itself threw — it normally reports rather than throws. */
  fatal: string | null;
};

const globalForHealth = globalThis as unknown as { __oparnaHealth?: Health };

/** Run the credential probe and remember the answer. Called at boot. */
export async function recordBootHealth(): Promise<Health> {
  let health: Health;
  try {
    health = { checkedAt: Math.floor(Date.now() / 1000), result: await probe(), fatal: null };
  } catch (err) {
    health = {
      checkedAt: Math.floor(Date.now() / 1000),
      result: null,
      fatal: err instanceof Error ? err.message : String(err),
    };
  }
  globalForHealth.__oparnaHealth = health;
  return health;
}

/**
 * What is wrong with the credential, in the user's terms — or null when it is fine.
 *
 * Returns null when no probe has run, rather than claiming health: an unproven credential is not
 * the same as a broken one, and the freshness treatment already covers "nothing has synced".
 */
export function credentialProblems(): string[] | null {
  const health = globalForHealth.__oparnaHealth;
  if (!health) return null;
  if (health.fatal) return [health.fatal];
  if (!health.result || health.result.ok) return null;
  return health.result.problems;
}
