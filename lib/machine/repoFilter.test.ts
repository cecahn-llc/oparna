import { describe, expect, it } from 'vitest';

import { hueFor } from '@/lib/design';
import { keepBands, machineChips, machineHref, selectedRepos, toggleRepo } from './repoFilter';

describe('machineChips', () => {
  it('takes a known repo’s colour, so a repo matches its Issues chip', () => {
    const chips = machineChips(
      [{ root: '/code/oparna', name: 'oparna', count: 2 }],
      [{ repo: 'cecahn-llc/oparna', path: '/code/oparna', hue: 3 }],
    );
    expect(chips).toEqual([{ repo: 'oparna', name: 'oparna', hue: 3, count: 2 }]);
  });

  it('derives a colour from the name for a checkout Settings doesn’t know', () => {
    const [chip] = machineChips([{ root: '/x/scratch', name: 'scratch', count: 1 }], []);
    expect(chip.hue).toBe(hueFor('scratch'));
  });

  it('folds two bands with one name into one chip, summing counts', () => {
    const chips = machineChips(
      [
        { root: '/a/app', name: 'app', count: 1 },
        { root: '/b/app', name: 'app', count: 4 },
      ],
      [],
    );
    expect(chips).toHaveLength(1);
    expect(chips[0].count).toBe(5);
  });
});

describe('keepBands', () => {
  const bands = [{ name: 'a' }, { name: 'b' }];
  it('keeps everything with nothing selected', () => {
    expect(keepBands(bands, new Set())).toEqual(bands);
  });
  it('keeps only the selected names', () => {
    expect(keepBands(bands, new Set(['b']))).toEqual([{ name: 'b' }]);
  });
});

describe('machineHref / toggleRepo / selectedRepos', () => {
  it('keeps extra params and the search when a chip changes', () => {
    expect(machineHref('/machine/sessions', ['oparna'], { q: 'fix', extra: { since: '30' } })).toBe(
      '/machine/sessions?since=30&repo=oparna&q=fix',
    );
  });
  it('is the bare path with nothing set', () => {
    expect(machineHref('/machine', [], { q: '  ' })).toBe('/machine');
  });
  it('toggles a name in and out', () => {
    expect(toggleRepo(new Set(['a']), 'b')).toEqual(['a', 'b']);
    expect(toggleRepo(new Set(['a', 'b']), 'a')).toEqual(['b']);
  });
  it('reads one or several repo params', () => {
    expect([...selectedRepos(['a', 'b', 'a'])]).toEqual(['a', 'b']);
    expect(selectedRepos(undefined).size).toBe(0);
  });
});
