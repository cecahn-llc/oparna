import { describe, expect, it } from 'vitest';

import {
  isSessionId,
  launchCommand,
  pickSessionName,
  readPane,
  sanitizeSessionName,
  scratchNames,
  stamp,
} from './launchPane';

/* Captured-pane fixtures, shaped on Claude Code 2.1.25x's Remote Control output. */

const TRUST_NO_SELECTED = `
 Do you trust the files in this folder?

 /Users/me/code/acme/encarta-worktrees/encarta-scratch-20261215-1030

 Quick safety check: is this a project you created or one you trust? Claude Code will be able
 to read, edit and execute files here.

 ❯ No, exit
   Yes, I trust this folder

 Enter to confirm · Esc to cancel
`;

const TRUST_YES_SELECTED = TRUST_NO_SELECTED.replace('❯ No, exit', '  No, exit').replace(
  '   Yes, I trust this folder',
  ' ❯ Yes, I trust this folder',
);

const ACTIVE = `
╭───────────────────────────────────────────╮
│ ✻ Welcome to Claude Code!                 │
╰───────────────────────────────────────────╯

 /remote-control is active · Code in CLI or at https://claude.ai/code/session_01AbCdEfGhIjKlMnOpQrStUv

>
  ⏵⏵ auto mode on (shift+tab to cycle)
`;

const LOGGED_OUT = `
╭───────────────────────────────────────────╮
│ ✻ Welcome to Claude Code!                 │
╰───────────────────────────────────────────╯

 Login expired · Please run /login
`;

describe('readPane', () => {
  it('reads the Remote Control banner and its session URL', () => {
    expect(readPane(ACTIVE)).toEqual({
      kind: 'active',
      url: 'https://claude.ai/code/session_01AbCdEfGhIjKlMnOpQrStUv',
    });
  });

  it('is active with no URL when the banner shows but the link is unreadable', () => {
    expect(readPane(' remote-control is active · Code in CLI or at https://claude.a')).toEqual({
      kind: 'active',
      url: null,
    });
  });

  it('sees the trust dialog with "No, exit" selected — never confirm that', () => {
    expect(readPane(TRUST_NO_SELECTED)).toEqual({ kind: 'trust', yesSelected: false });
  });

  it('sees the trust dialog once the marker is on the Yes row', () => {
    expect(readPane(TRUST_YES_SELECTED)).toEqual({ kind: 'trust', yesSelected: true });
  });

  it('spots each lapsed-login marker', () => {
    expect(readPane(LOGGED_OUT).kind).toBe('loggedOut');
    expect(readPane('OAuth token unavailable — run /login').kind).toBe('loggedOut');
    expect(readPane('Not logged in').kind).toBe('loggedOut');
    expect(readPane('/remote-control requires a claude.ai subscription. Run /login').kind).toBe(
      'loggedOut',
    );
  });

  it('does not mistake the login-expiry warning for a lapsed login', () => {
    const pane = [
      ' ▐▛███▛█   Claude Code v2.1.348',
      '⚠ Your login expires in 1 day · run /login to renew',
      '❯ ',
    ].join('\n');
    expect(readPane(pane).kind).toBe('starting');
    expect(readPane(`${pane}\n  /remote-control is active · at https://claude.ai/code/session_X1`)).toEqual({
      kind: 'active',
      url: 'https://claude.ai/code/session_X1',
    });
  });

  it('ignores a login phrase quoted high up in an old transcript', () => {
    const pane = ['> how do I run /login again?', ...Array(15).fill('…'), '> '].join('\n');
    expect(readPane(pane).kind).toBe('starting');
  });

  it('is starting for a blank or unfamiliar pane', () => {
    expect(readPane('').kind).toBe('starting');
    expect(readPane('Loading…').kind).toBe('starting');
  });
});

describe('session names', () => {
  const at = new Date(2026, 11, 5, 9, 7, 3); // 2026-12-05 09:07:03 local

  it('stamps YYYYMMDD-HHMM in local time', () => {
    expect(stamp(at)).toBe('20261205-0907');
  });

  it('folds the characters tmux forbids', () => {
    expect(sanitizeSessionName('cecahn.site:x/y z')).toBe('cecahn-site-x-y-z');
    expect(sanitizeSessionName('oparna-20261205-0907')).toBe('oparna-20261205-0907');
  });

  it('takes the name when free, appends seconds on a collision, and refuses after that', () => {
    expect(pickSessionName('oparna-20261205-0907', at, () => false)).toBe('oparna-20261205-0907');
    const one = new Set(['oparna-20261205-0907']);
    expect(pickSessionName('oparna-20261205-0907', at, (n) => one.has(n))).toBe(
      'oparna-20261205-0907-03',
    );
    const both = new Set(['oparna-20261205-0907', 'oparna-20261205-0907-03']);
    expect(pickSessionName('oparna-20261205-0907', at, (n) => both.has(n))).toBeNull();
  });

  it('sanitises before checking, so the check is against the name tmux would use', () => {
    const taken = new Set(['my-site-20261205-0907']);
    expect(pickSessionName('my.site-20261205-0907', at, (n) => taken.has(n))).toBe(
      'my-site-20261205-0907-03',
    );
  });
});

describe('scratchNames', () => {
  const at = new Date(2026, 11, 5, 9, 7, 3);

  it('names the branch scratch-YYYYMMDD-HHMM and the folder after the repo', () => {
    expect(scratchNames('encarta', at, () => false)).toEqual({
      branch: 'scratch-20261205-0907',
      folder: 'encarta-scratch-20261205-0907',
    });
  });

  it('appends seconds when the branch already exists', () => {
    expect(scratchNames('encarta', at, (b) => b === 'scratch-20261205-0907')).toEqual({
      branch: 'scratch-20261205-090703',
      folder: 'encarta-scratch-20261205-090703',
    });
  });
});

describe('launchCommand', () => {
  it('starts fresh with no session id', () => {
    expect(launchCommand()).toBe('claude --permission-mode auto --remote-control');
    expect(launchCommand(null)).toBe('claude --permission-mode auto --remote-control');
  });

  it('resumes with --resume on the same top-level --remote-control form', () => {
    expect(launchCommand('7f3a09c1-2b4d-4e5f-8a9b-0c1d2e3f4a5b')).toBe(
      'claude --permission-mode auto --resume 7f3a09c1-2b4d-4e5f-8a9b-0c1d2e3f4a5b --remote-control',
    );
  });

  it('refuses anything that is not hex and dashes — it reaches sh -c', () => {
    for (const bad of ['abc; rm -rf ~', '$(id)', 'abc def', '-abc', 'xyz']) {
      expect(isSessionId(bad)).toBe(false);
      expect(launchCommand(bad)).toBeNull();
    }
  });
});
