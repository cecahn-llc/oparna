import { describe, expect, it } from 'vitest';

import { parsePanes, resolveTmux } from './introspect';
import { attachCommand, killCommand } from './tmuxCommand';

/** #62: which tmux session holds a Claude process, walked up the process tree. */
describe('resolveTmux', () => {
  // launchd(1) → tmux server(100) → pane shell(200) → claude(300); a script layer under 210.
  const parentOf = new Map([
    [100, 1],
    [200, 100],
    [300, 200],
    [210, 100],
    [211, 210],
    [212, 211],
    [500, 1], // a VS Code terminal shell
    [501, 500],
  ]);
  const panes = new Map([
    [200, 'oparna-20261117-0930'],
    [210, 'widgets-rc'],
  ]);

  it('finds the session for a direct child of a pane', () => {
    expect(resolveTmux(300, parentOf, panes)).toBe('oparna-20261117-0930');
  });

  it('finds it through intermediate processes', () => {
    expect(resolveTmux(212, parentOf, panes)).toBe('widgets-rc');
  });

  it('is null for a process with no pane ancestor', () => {
    expect(resolveTmux(501, parentOf, panes)).toBeNull();
  });

  it('is null for an unknown pid', () => {
    expect(resolveTmux(9999, parentOf, panes)).toBeNull();
  });

  it('stops on a cycle instead of looping', () => {
    const loop = new Map([
      [10, 11],
      [11, 10],
    ]);
    expect(resolveTmux(10, loop, panes)).toBeNull();
  });
});

describe('attachCommand', () => {
  it('leaves an ordinary session name unquoted', () => {
    expect(attachCommand('oparna-20261117-0930')).toBe('tmux attach -t oparna-20261117-0930');
  });

  it('quotes a name the shell would split or expand', () => {
    expect(attachCommand('my session')).toBe("tmux attach -t 'my session'");
    expect(attachCommand("it's")).toBe("tmux attach -t 'it'\\''s'");
  });

  it('quotes the same way for kill-session', () => {
    expect(killCommand('my session')).toBe("tmux kill-session -t 'my session'");
  });
});

describe('parsePanes', () => {
  it('reads pane pid and session name, splitting on the first space', () => {
    const panes = parsePanes('66798 ReelTrak-ed2f050a\n68628 my session\n\n');
    expect(panes.get(66798)).toBe('ReelTrak-ed2f050a');
    expect(panes.get(68628)).toBe('my session');
    expect(panes.size).toBe(2);
  });

  it('skips lines that are not "<pid> <name>" — the old tab format as tmux escapes it without a locale', () => {
    expect(parsePanes('66798_ReelTrak-ed2f050a').size).toBe(0);
    expect(parsePanes('abc name').size).toBe(0);
  });
});

