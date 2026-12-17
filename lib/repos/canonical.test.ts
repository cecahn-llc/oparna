import { describe, expect, it } from 'vitest';

import { namesToLookUp, planRecord, type ExistingRow, type Identities } from './canonical';

/**
 * Discovery places a checkout by GitHub's numeric repository id (#79 review, round 3). Each case is
 * one the name-based rule got wrong.
 */

const c = (repo: string, path: string) => ({ repo, path, lastCommitAt: 1 });
const ids = (entries: [string, { id: number; canonical: string } | null][]): Identities =>
  new Map(entries.map(([k, v]) => [k.toLowerCase(), v]));
const keys = (plan: ReturnType<typeof planRecord>) => plan.upserts.map((u) => [u.repo, u.path]);

describe('planRecord', () => {
  it('asks GitHub nothing when every origin already has its row', () => {
    const rows: ExistingRow[] = [{ repo: 'o/app', path: '/code/app', remote: 'o/app', githubId: 1 }];
    expect(namesToLookUp([c('O/App', '/code/app')], rows)).toEqual([]);
    expect(keys(planRecord([c('O/App', '/code/app')], rows, new Map()))).toEqual([
      ['o/app', '/code/app'],
    ]);
  });

  it('keeps a renamed repo on its row when the origin is updated — hidden repos included', () => {
    // The row was never polled (hidden), so its id isn't known: both names are looked up.
    const rows: ExistingRow[] = [{ repo: 'old/app', path: '/code/app', remote: 'old/app', githubId: null }];
    expect(namesToLookUp([c('new/app', '/code/app')], rows).sort()).toEqual(['new/app', 'old/app']);
    const plan = planRecord(
      [c('new/app', '/code/app')],
      rows,
      ids([
        ['new/app', { id: 7, canonical: 'new/app' }],
        ['old/app', { id: 7, canonical: 'new/app' }],
      ]),
    );
    expect(keys(plan)).toEqual([['old/app', '/code/app']]);
    expect(plan.displaced).toEqual([]);
    expect(plan.ids).toEqual([{ repo: 'old/app', githubId: 7 }]);
  });

  it('records a repointed origin as a new repo and displaces the old row', () => {
    const rows: ExistingRow[] = [{ repo: 'up/app', path: '/code/app', remote: 'up/app', githubId: 1 }];
    const plan = planRecord(
      [c('me/app-fork', '/code/app')],
      rows,
      ids([['me/app-fork', { id: 2, canonical: 'me/app-fork' }]]),
    );
    expect(keys(plan)).toEqual([['me/app-fork', '/code/app']]);
    expect(plan.displaced).toEqual(['up/app']);
  });

  it('corrects a pre-upgrade row whose origin was repointed (no remote recorded)', () => {
    const rows: ExistingRow[] = [{ repo: 'up/app', path: '/code/app', remote: null, githubId: null }];
    const plan = planRecord(
      [c('me/fork', '/code/app')],
      rows,
      ids([
        ['me/fork', { id: 2, canonical: 'me/fork' }],
        ['up/app', { id: 1, canonical: 'up/app' }],
      ]),
    );
    expect(keys(plan)).toEqual([['me/fork', '/code/app']]);
    expect(plan.displaced).toEqual(['up/app']);
  });

  it('folds a second clone under an old name onto the one row, without moving it', () => {
    const rows: ExistingRow[] = [{ repo: 'new/app', path: '/b', remote: 'new/app', githubId: 7 }];
    const plan = planRecord(
      [c('old/app', '/a'), c('new/app', '/b')],
      rows,
      ids([['old/app', { id: 7, canonical: 'new/app' }]]),
    );
    expect(keys(plan)).toEqual([['new/app', '/b']]);
    expect(plan.displaced).toEqual([]);
  });

  it('changes nothing at a path GitHub couldn’t be asked about', () => {
    const rows: ExistingRow[] = [{ repo: 'up/app', path: '/code/app', remote: 'up/app', githubId: 1 }];
    const plan = planRecord([c('me/fork', '/code/app')], rows, new Map());
    expect(plan.upserts).toEqual([]);
    expect(plan.displaced).toEqual([]);
  });

  it('records a brand-new checkout under GitHub’s name for it', () => {
    const plan = planRecord(
      [c('Me/Thing', '/code/thing')],
      [],
      ids([['me/thing', { id: 9, canonical: 'me/thing' }]]),
    );
    expect(plan.upserts).toEqual([
      { repo: 'me/thing', path: '/code/thing', lastCommitAt: 1, remote: 'Me/Thing', githubId: 9 },
    ]);
  });

  it('records a checkout GitHub can’t see under the origin’s spelling', () => {
    const plan = planRecord([c('me/gone', '/code/gone')], [], ids([['me/gone', null]]));
    expect(keys(plan)).toEqual([['me/gone', '/code/gone']]);
  });

  it('doesn’t fold a new repo that took a renamed repo’s old name into the renamed one', () => {
    // me/foo (id 1) was renamed me/bar and re-keyed; its row still remembers the old spelling.
    const rows: ExistingRow[] = [{ repo: 'me/bar', path: '/code/foo', remote: 'me/foo', githubId: 1 }];
    // A brand-new me/foo (id 2) is cloned elsewhere.
    expect(namesToLookUp([c('me/foo', '/code/new-foo')], rows)).toEqual(['me/foo']);
    const plan = planRecord(
      [c('me/foo', '/code/new-foo')],
      rows,
      ids([['me/foo', { id: 2, canonical: 'me/foo' }]]),
    );
    expect(keys(plan)).toEqual([['me/foo', '/code/new-foo']]);
    expect(plan.displaced).toEqual([]);
  });

  it('keeps a renamed repo whose origin still says the old name on its row, via the id', () => {
    const rows: ExistingRow[] = [{ repo: 'me/bar', path: '/code/foo', remote: 'me/foo', githubId: 1 }];
    const plan = planRecord(
      [c('me/foo', '/code/foo')],
      rows,
      ids([['me/foo', { id: 1, canonical: 'me/bar' }]]),
    );
    expect(keys(plan)).toEqual([['me/bar', '/code/foo']]);
  });
});
