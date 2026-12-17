/**
 * Server startup.
 *
 * Next calls `register()` once when the server process boots — which is the only place the poll
 * loop can be started from. Without this the scheduler exists but never runs, and the mirror only
 * ever updates when a page load happens to trigger an on-view refresh.
 */
export async function register(): Promise<void> {
  // `register` also runs for the edge runtime, which has no SQLite and no timers worth starting.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // Imported lazily so the edge build never pulls in better-sqlite3.
  const { startPoller } = await import('./lib/poll');
  const { recordBootHealth } = await import('./lib/health');

  // Sign-in: the gate refuses every request without a usable token, so say so once, loudly, here.
  const { checkToken } = await import('./lib/auth');
  const signin = checkToken();
  if (!signin.ok) console.error(`[boot] not serving — ${signin.problem}`);

  // Check the credential before anything depends on it, and keep the answer so the UI can say what
  // is wrong. Deliberately does not throw: under launchd's KeepAlive a throw is a crash-loop, which
  // is less legible than a running app that names the problem.
  const health = await recordBootHealth();
  if (health.fatal) {
    console.error(`[boot] credential unusable: ${health.fatal}`);
  } else if (health.result && !health.result.ok) {
    console.error('[boot] credential problems:');
    for (const p of health.result.problems) console.error(`  • ${p}`);
  } else if (health.result) {
    const via = health.result.source === 'env' ? '.env' : 'gh';
    console.log(`[boot] credential ok — ${health.result.login} via ${via}`);
    for (const w of health.result.warnings) console.warn(`[boot] credential warning: ${w}`);
  }

  // Repo discovery (#69). Not awaited: a scan is a second or two of `git` calls, and nothing about
  // serving the first page should wait on it — Settings → Repos simply fills in when it lands.
  // `rescanRepos` never throws; the catch is for the import itself.
  void import('./lib/repos/discover')
    .then(({ rescanRepos, startRepoRescans }) => {
      startRepoRescans();
      return rescanRepos();
    })
    .then((s) =>
      s.error
        ? console.error(`[boot] repo scan failed: ${s.error}`)
        : console.log(`[boot] repo scan: ${s.found} repos (${s.added} new) in ${s.ms}ms`),
    )
    .catch((err) =>
      console.error('[boot] repo scan failed:', err instanceof Error ? err.message : err),
    );

  try {
    startPoller();
    console.log('[boot] poll scheduler started');
  } catch (err) {
    // A failure here must not stop the server coming up: the UI reads the mirror, so a stale list
    // is still a usable one, and the freshness treatment is what tells you it is stale.
    console.error('[boot] startup tasks failed:', err instanceof Error ? err.message : err);
  }
}
