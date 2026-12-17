'use server';

import { redirect } from 'next/navigation';

import { launchRemoteControl } from '@/lib/machine/launch';
import { sessionsView } from '@/lib/machine/sessions';

/**
 * Picking a stored session back up.
 *
 * **It goes through oparna's own launcher** (`lib/machine/launch.ts`, #76), in its resume mode
 * (#78): `claude --permission-mode auto --resume <id> --remote-control` in a detached tmux session,
 * with the same trust-dialog answering, banner wait and URL scrape as a fresh Remote Start.
 *
 * **This is the one verb in the machine planes that starts something**, which is why it lives here
 * rather than on `/machine` — #42's plane observes and stops, deliberately, and a resume button
 * there would have quietly repealed that.
 */

/**
 * Resume one stored session and hand back its claude.ai link.
 *
 * The session is **re-resolved from the live machine** rather than trusted from the form, the same
 * way #42's stop actions are: a page rendered a minute ago may be offering a resume for a session
 * somebody has since opened in a terminal, and resuming one that is already running forks it
 * instead of continuing it.
 */
export async function resumeSession(sessionId: string, since: string | null): Promise<void> {
  const back = since ? `/machine/sessions?since=${encodeURIComponent(since)}` : '/machine/sessions';
  const to = (params: Record<string, string>) =>
    `${back}${back.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}`;

  const view = await sessionsView(null);
  const session = [...view.repos.flatMap((r) => r.sessions), ...view.stranded].find(
    (s) => s.sessionId === sessionId,
  );

  let destination: string;
  if (!session) destination = to({ problem: 'That session is no longer on this machine.' });
  else if (session.resumeBlockedBy) destination = to({ problem: `Not resumed — ${session.resumeBlockedBy}.` });
  else {
    // tmux is the durable handle for a Remote Control session: Claude retitles the session itself
    // once it has a conversation, so the launch name never shows up in the roster. Short id rather
    // than the title, because the title is prose and this has to survive `tr './:' '---'`.
    const name = `${session.cwd.split('/').filter(Boolean).pop() ?? 'session'}-${sessionId.slice(0, 8)}`;

    const launched = await launchRemoteControl({
      dir: session.cwd,
      sessionName: name,
      resumeId: sessionId,
    });
    if (launched.ok) {
      destination = launched.url
        ? to({ opened: launched.url })
        : to({ problem: 'It started, but no session link came back. Check it in the Claude app.' });
    } else if (launched.exists) {
      // A tmux session by this name already exists, which for this caller means it was already
      // resumed — a fact, not a failure.
      destination = to({ problem: `Already resumed — it is running as tmux session ${launched.session}.` });
    } else {
      // A session still running was resumed, just not ready — so not "Not resumed". Its problem
      // ends in a tmux command, which a trailing full stop would break when copied.
      destination = to({
        problem: launched.session
          ? `${launched.problem.charAt(0).toUpperCase()}${launched.problem.slice(1)}`
          : `Not resumed — ${launched.problem}.`,
      });
    }
  }

  // Last, and never inside a try: `redirect` works by throwing.
  redirect(destination);
}
