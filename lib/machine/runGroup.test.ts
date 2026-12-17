import { chmodSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { runGroup } from './runGroup';

/**
 * A stand-in for the spawner's shape: bash whose real work happens in a CHILD (`$(…)`), which is
 * what a launcher script is. If a timeout only kills bash, the child finishes and
 * writes its marker anyway — the bug this exists to prevent.
 */
function script(body: string): { file: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'rungroup-'));
  const file = join(dir, 'spawn.sh');
  writeFileSync(file, `#!/bin/bash\n${body}\n`);
  chmodSync(file, 0o755);
  return { file, dir };
}

describe('runGroup', () => {
  it('returns the exit code and output of a command that finishes', async () => {
    const { file } = script('echo "URL=https://claude.ai/x"; echo oops >&2; exit 4');
    const r = await runGroup(file, [], { timeoutMs: 5_000, env: process.env });
    expect(r).toMatchObject({ code: 4, stdout: 'URL=https://claude.ai/x\n', stderr: 'oops\n' });
  });

  it('on timeout stops the children too, so nothing finishes after it is called abandoned', async () => {
    const { file, dir } = script(`OUT="$(sleep 1.5; touch "$1/finished"; echo done)"; echo "$OUT"`);
    const r = await runGroup(file, [dir], { timeoutMs: 300, env: process.env });
    expect(r.code).toBe('ETIMEDOUT');
    // Wait past when the child would have finished, had it survived.
    await new Promise((res) => setTimeout(res, 2_000));
    expect(existsSync(join(dir, 'finished'))).toBe(false);
  });

  it('gives up waiting after the grace, but `exited` holds until the straggler is really gone', async () => {
    // Ignores SIGTERM, so it outlives a short grace by seconds and exits on its own at ~4s.
    //
    // Why this was flaky (#66): with a 200ms timeout, a loaded machine could deliver TERM before bash
    // had even reached `trap`, so the "straggler" died at once and `exited` resolved immediately. The
    // timeout now leaves bash a full second to install the trap, and the gap between "answered"
    // (~1.3s) and "really gone" (~4s) leaves no real-time race to lose.
    const { file } = script(`trap '' TERM; sleep 4`);
    const t0 = Date.now();
    const r = await runGroup(file, [], { timeoutMs: 1_000, graceMs: 300, env: process.env });
    expect(r.code).toBe('ETIMEDOUT');
    const answeredAt = Date.now() - t0;
    expect(answeredAt).toBeLessThan(3_000);
    // Settle anything already queued, without waiting on the clock.
    const settled = await Promise.race([r.exited.then(() => true), Promise.resolve(false)]);
    expect(settled).toBe(false);
    await r.exited;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(3_500);
  }, 15_000);

  it('names a missing command instead of throwing', async () => {
    const r = await runGroup('/nonexistent/launch.sh', [], { timeoutMs: 1_000, env: process.env });
    expect(r.code).toBe('ENOENT');
  });
});
