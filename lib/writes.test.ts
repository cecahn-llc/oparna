import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

// Point the mirror at memory before anything imports it — both `readEnv()` and the db handle cache
// on first use, so this has to happen before the module graph below is pulled in.
process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { db } = await import('@/db');
const { migrate } = await import('drizzle-orm/better-sqlite3/migrator');
const schema = await import('@/db/schema');
const {
  recordFailure,
  clearFailuresFor,
  listFailures,
  issueStateTargetFor,
  applyStateLocally,
  rollbackStateLocally,
  applyAssigneesLocally,
  assigneesFor,
} = await import('./writes');

beforeAll(() => {
  migrate(db as never, { migrationsFolder: 'db/migrations' });
});

beforeEach(async () => {
  for (const t of [schema.writeFailures, schema.issueAssignees, schema.issues]) {
    await db.delete(t);
  }
  await db.insert(schema.issues).values({
    nodeId: 'I_1',
    kind: 'Issue',
    repo: 'alice/widgets',
    number: 1,
    title: 'A thing',
  });
});

describe('write failures', () => {
  it('records GitHub own words and clears on a later success', async () => {
    await recordFailure('I_1', 'state', 'closed as done', new Error('GitHub said no'));
    expect(await listFailures()).toHaveLength(1);
    expect((await listFailures())[0].error).toBe('GitHub said no');

    await clearFailuresFor('I_1', 'state');
    expect(await listFailures()).toHaveLength(0);
  });

  it('clears only the write that succeeded', async () => {
    await recordFailure('I_1', 'state', 'open', new Error('a'));
    await recordFailure('I_1', 'owner', 'dk', new Error('b'));

    await clearFailuresFor('I_1', 'state');

    const left = await listFailures();
    expect(left).toHaveLength(1);
    expect(left[0].what).toBe('owner');
  });
});

describe('issue state — close and reopen', () => {
  it('targets the issue by its node id, with its state before the write', async () => {
    await db.update(schema.issues).set({ state: 'OPEN', stateReason: null });
    expect(await issueStateTargetFor('I_1')).toEqual({
      issueNodeId: 'I_1',
      previous: { state: 'OPEN', stateReason: null, closedAt: null },
    });
  });

  it('does not resolve a board item id any more — identity is the issue node id (#71)', async () => {
    expect(await issueStateTargetFor('PVTI_item1')).toBeNull();
  });

  it('arms the flip-back guard on a write and disarms it on a rollback', async () => {
    await db.update(schema.issues).set({ state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: 1000 });
    const target = await issueStateTargetFor('I_1');
    expect(target).not.toBeNull();

    await applyStateLocally('I_1', { state: 'OPEN', stateReason: null });
    const [opened] = await db.select().from(schema.issues);
    expect([opened.state, opened.stateReason, opened.closedAt]).toEqual(['OPEN', null, null]);
    expect(opened.localWriteAt).not.toBeNull();

    // A refused write never moves GitHub's updatedAt, so a guard left armed would block every
    // later poll of this issue. The rollback puts the exact previous state back and disarms it.
    await rollbackStateLocally('I_1', target!.previous);
    const [back] = await db.select().from(schema.issues);
    expect([back.state, back.stateReason, back.closedAt]).toEqual(['CLOSED', 'NOT_PLANNED', 1000]);
    expect(back.localWriteAt).toBeNull();
  });

  it('has no target for a pull request — only issues close from the menu', async () => {
    await db.update(schema.issues).set({ kind: 'PullRequest' });
    expect(await issueStateTargetFor('I_1')).toBeNull();
  });

  it('has no target for an id the mirror has never seen', async () => {
    expect(await issueStateTargetFor('I_nope')).toBeNull();
  });
});

describe('assignees — on the issue', () => {
  it('writes issue_assignees and stamps the local write', async () => {
    await applyAssigneesLocally('I_1', [{ login: 'dk', name: 'D K', avatarUrl: 'u' }]);
    expect(await assigneesFor('I_1')).toEqual([{ login: 'dk', name: 'D K', avatarUrl: 'u' }]);
    const [row] = await db.select().from(schema.issues);
    expect(row.localWriteAt).not.toBeNull();

    await applyAssigneesLocally('I_1', [], { rollback: true });
    expect(await assigneesFor('I_1')).toEqual([]);
    const [after] = await db.select().from(schema.issues);
    expect(after.localWriteAt).toBeNull();
  });
});
