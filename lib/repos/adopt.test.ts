import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Add finding a repo already on this machine (#79 review), against a real in-memory database: it
 * shows the repo and points the row at the checkout it found.
 */

vi.mock('@/lib/repos/discover', async (orig) => ({
  ...(await orig<typeof import('@/lib/repos/discover')>()),
  recordCheckout: vi.fn(),
}));

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const { adoptExisting } = await import('./add');
const { recordCheckout } = await import('./discover');

beforeAll(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

beforeEach(async () => {
  vi.mocked(recordCheckout).mockReset();
  await db.delete(schema.repos);
});

const rows = async () =>
  (await db.select().from(schema.repos)).map((r) => [r.repo, r.visibility]);

describe('adoptExisting', () => {
  it('points a row at the checkout Add found when its old folder is gone', async () => {
    await db.insert(schema.repos).values({ repo: 'o/r', path: '/code/old/r', visibility: 'hidden' });
    await adoptExisting({ repo: 'o/r', path: '/code/personal/r' });
    const [row] = await db.select().from(schema.repos);
    expect([row.path, row.visibility]).toEqual(['/code/personal/r', 'shown']);
  });

  it('shows a hidden repo Add found already checked out', async () => {
    await db.insert(schema.repos).values({ repo: 'o/r', path: '/code/r', visibility: 'hidden' });
    expect(await adoptExisting({ repo: 'O/R', path: '/code/r' })).toBe('o/r');
    expect(await rows()).toEqual([['o/r', 'shown']]);
    expect(recordCheckout).not.toHaveBeenCalled();
  });

  it('shows an auto repo the 60-day rule would hide', async () => {
    await db
      .insert(schema.repos)
      .values({ repo: 'o/r', path: '/code/r', lastCommitAt: 0, openCount: 0 });
    await adoptExisting({ repo: 'o/r', path: '/code/r' });
    expect(await rows()).toEqual([['o/r', 'shown']]);
  });

  it('records a checkout the scan hasn’t seen, then shows it', async () => {
    vi.mocked(recordCheckout).mockImplementation(async (path) => {
      await db.insert(schema.repos).values({ repo: 'o/r', path });
      return { repo: 'o/r', path, lastCommitAt: null } as never;
    });
    expect(await adoptExisting({ repo: 'o/r', path: '/code/r' })).toBe('o/r');
    expect(await rows()).toEqual([['o/r', 'shown']]);
  });
});
