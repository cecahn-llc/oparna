import 'server-only';

import { spawn } from 'node:child_process';

export type GroupResult = {
  /** The exit code, or the reason there isn't one: `ETIMEDOUT`, or a spawn error such as `ENOENT`. */
  code: number | string;
  stdout: string;
  stderr: string;
  /**
   * Settles when the process group's leader has actually exited. Normally already settled; after a
   * timeout whose group outlived the grace, it is the only honest signal that the start is over.
   */
  exited: Promise<void>;
};

/** How long a timed-out group gets to exit after SIGTERM before we stop waiting for it. */
const GROUP_EXIT_GRACE_MS = 5_000;

/**
 * Run a command in its OWN process group, and on timeout signal the whole group.
 *
 * **Why not `execFile`'s `timeout`:** it SIGTERMs the direct child only. The spawner is bash, and
 * the work happens in its children — a shell script inside a `$(…)`, `git`,
 * `tmux`. Killing bash alone left those running, so a start the screen called "abandoned" carried
 * on and came up anyway, after the project had been unlocked for a second tap. That is two sessions
 * and two scratch worktrees, which is exactly what the in-flight guard exists to prevent.
 *
 * **Detached, so `-pid` addresses the group** — and only for signalling; it is still awaited, never
 * `unref`'d. A session `tmux` already created survives, because the tmux server daemonizes into its
 * own session; that is the honest outcome, and Machine › Running shows it.
 *
 * **The result arrives once the group has exited, or after a grace period** — the screen must not
 * hang on a child that ignores SIGTERM or is stuck in uninterruptible IO. Whoever holds a lock for
 * this run releases it on `exited`, not on the result: that is what keeps a straggler from being
 * joined by a second start. SIGTERM only, never SIGKILL — the same rule as the Running plane's
 * stop; a stuck child is something to look at, not to destroy without asking.
 */
export function runGroup(
  file: string,
  args: string[],
  opts: {
    timeoutMs: number;
    env: Record<string, string | undefined>;
    /** How long to wait for the group after a timeout before answering anyway. Default 5s. */
    graceMs?: number;
  },
): Promise<GroupResult> {
  let markExited: () => void = () => {};
  const exited = new Promise<void>((res) => (markExited = res));

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let grace: NodeJS.Timeout | undefined;

    const finish = (code: number | string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (grace) clearTimeout(grace);
      resolve({ code: timedOut ? 'ETIMEDOUT' : code, stdout, stderr, exited });
    };

    const child = spawn(file, args, {
      detached: true,
      env: opts.env as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    child.on('error', (err: NodeJS.ErrnoException) => {
      markExited(); // never started, so nothing is left running
      finish(err.code ?? 'ESPAWN');
    });
    child.on('close', (code, signal) => {
      markExited();
      finish(code ?? signal ?? 'ESIGNAL');
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM');
      } catch {
        // The group is already gone — the close event will settle this.
      }
      grace = setTimeout(() => finish('ETIMEDOUT'), opts.graceMs ?? GROUP_EXIT_GRACE_MS);
    }, opts.timeoutMs);
  });
}
