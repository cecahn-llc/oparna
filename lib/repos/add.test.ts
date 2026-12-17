import { describe, expect, it, vi } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { resolveAdd } = await import('./add');
import type { AddDeps } from './add';

/** A world with nothing in it but what each test adds — GitHub and the disk are both fakes. */
function deps(over: Partial<AddDeps> = {}): AddDeps & { lookup: ReturnType<typeof vi.fn> } {
  return {
    lookup: vi.fn(async (repo: string) => ({
      ok: true as const,
      repo,
      archived: false,
      defaultBranch: 'main',
    })),
    known: async () => [],
    exists: async () => false,
    remoteOf: async () => null,
    roots: ['/Users/me/code'],
    home: '/Users/me',
    ...over,
  } as AddDeps & { lookup: ReturnType<typeof vi.fn> };
}

describe('resolveAdd', () => {
  it('refuses something that is not a GitHub repo without asking GitHub', async () => {
    const d = deps();
    const r = await resolveAdd('https://gitlab.com/o/r', null, d);
    expect(r.kind).toBe('invalid');
    expect(d.lookup).not.toHaveBeenCalled();
  });

  it('stops at GitHub when the gh login cannot see the repo, before looking at the disk', async () => {
    const exists = vi.fn(async () => false);
    const d = deps({
      lookup: vi.fn(async () => ({ ok: false as const, error: 'The gh login can’t see o/r' })),
      exists,
    });
    const r = await resolveAdd('o/r', null, d);
    expect(r).toEqual({ kind: 'unreachable', repo: 'o/r', error: 'The gh login can’t see o/r' });
    expect(exists).not.toHaveBeenCalled();
  });

  it('points at an existing checkout instead of cloning', async () => {
    const d = deps({
      known: async () => [{ repo: 'cecahn-llc/oparna', path: '/Users/me/code/personal/oparna' }],
      exists: async (p) => p === '/Users/me/code/personal/oparna',
    });
    const r = await resolveAdd('https://github.com/Cecahn-LLC/oparna/issues/3', null, d);
    expect(r).toEqual({
      kind: 'existing',
      repo: 'cecahn-llc/oparna',
      path: '/Users/me/code/personal/oparna',
    });
  });

  it('does not count a row whose checkout is gone as existing', async () => {
    const d = deps({ known: async () => [{ repo: 'o/r', path: '/Users/me/code/gone/r' }] });
    const r = await resolveAdd('o/r', null, d);
    expect(r.kind).toBe('clone');
  });

  it('plans a clone into the suggested folder under GitHub’s spelling', async () => {
    const d = deps({
      lookup: vi.fn(async () => ({
        ok: true as const,
        repo: 'octocat/Hello-World',
        archived: false,
        defaultBranch: 'master',
      })),
    });
    const r = await resolveAdd('octocat/hello-world', null, d);
    expect(r).toEqual({
      kind: 'clone',
      repo: 'octocat/Hello-World',
      archived: false,
      defaultBranch: 'master',
      folder: '/Users/me/code',
      target: '/Users/me/code/Hello-World',
    });
  });

  it('refuses a folder outside the scan roots', async () => {
    const r = await resolveAdd('o/r', '/tmp', deps());
    expect(r.kind).toBe('refused');
  });

  it('refuses a target that exists and holds something else', async () => {
    const d = deps({
      exists: async (p) => p === '/Users/me/code/r',
      remoteOf: async () => 'someone/else',
    });
    const r = await resolveAdd('o/r', '~/code', d);
    expect(r.kind).toBe('refused');
    if (r.kind === 'refused') expect(r.error).toMatch(/already exists and holds someone\/else/);
  });

  it('points at a target that exists and is the same repo', async () => {
    const d = deps({
      exists: async (p) => p === '/Users/me/code/r',
      remoteOf: async () => 'o/r',
    });
    expect(await resolveAdd('o/r', '~/code', d)).toEqual({
      kind: 'existing',
      repo: 'o/r',
      path: '/Users/me/code/r',
    });
  });
});
