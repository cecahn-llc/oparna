import { describe, expect, it } from 'vitest';

import { DEFAULT_WINDOW_DAYS, lastRunLabel, resolveWindow, resumeBlockedReason } from './sessions';

const base = {
  sessionId: 'abc',
  cwd: '/Users/me/code/thing',
  title: 'A conversation',
  titleSource: 'title' as const,
  branch: 'main',
  lastRun: 0,
  bytes: 1024,
  stranded: false,
  running: null,
};

describe('resumeBlockedReason', () => {
  it('lets a session with a directory and no live process be picked up', () => {
    expect(resumeBlockedReason(base)).toBeNull();
  });

  it('refuses a session whose working directory is gone, and says so', () => {
    expect(resumeBlockedReason({ ...base, stranded: true })).toBe(
      'its working directory no longer exists',
    );
  });

  it('refuses a session someone is in right now — resuming a live one forks it', () => {
    expect(resumeBlockedReason({ ...base, running: { pid: 4242, name: 'work' } })).toBe(
      'it is running right now (pid 4242)',
    );
  });

  it('names the missing directory first when a stranded session is also somehow live', () => {
    // Order matters only in that the refusal must be stable; both are refusals either way.
    expect(
      resumeBlockedReason({ ...base, stranded: true, running: { pid: 1, name: 'x' } }),
    ).toBe('its working directory no longer exists');
  });
});

describe('resolveWindow', () => {
  it('reads the two windows and the everything case', () => {
    expect(resolveWindow('7')).toBe(7);
    expect(resolveWindow('30')).toBe(30);
    expect(resolveWindow('all')).toBeNull();
  });

  it('falls back to the default rather than erroring on anything else', () => {
    for (const bad of [undefined, '', 'banana', '9999', '-1']) {
      expect(resolveWindow(bad)).toBe(DEFAULT_WINDOW_DAYS);
    }
  });
});

describe('lastRunLabel', () => {
  const now = Date.parse('2026-09-20T12:00:00.000Z');
  const ago = (ms: number) => lastRunLabel(now - ms, now);

  it('scales from minutes to weeks, because a session corpus spans months', () => {
    expect(ago(10_000)).toBe('just now');
    expect(ago(9 * 60_000)).toBe('9m ago');
    expect(ago(5 * 3_600_000)).toBe('5h ago');
    expect(ago(3 * 86_400_000)).toBe('3d ago');
    expect(ago(40 * 86_400_000)).toBe('5w ago');
  });

  it('does not report a clock skew as the future', () => {
    expect(lastRunLabel(now + 60_000, now)).toBe('just now');
  });
});
