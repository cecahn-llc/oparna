import { describe, expect, it } from 'vitest';

import { buildNavSections, isCurrentItem, totalOpenPrs } from './navModel';

describe('buildNavSections', () => {
  const sections = buildNavSections(7);

  it('groups the sidebar as Local, Git, Settings, in that order', () => {
    expect(sections.map((s) => s.label)).toEqual(['Local', 'Git', 'Settings']);
  });

  it('leads Local with Remote Start, then Running and Stored Sessions', () => {
    expect(sections[0].items.map((i) => i.label)).toEqual([
      'Remote Start',
      'Running',
      'Stored Sessions',
    ]);
  });

  it('has exactly one Issues and one PRs item under Git, with the count on PRs', () => {
    expect(sections[1].items.map((i) => [i.label, i.count])).toEqual([
      ['Issues', undefined],
      ['PRs', 7],
    ]);
  });

  it('has only Repos under Settings', () => {
    expect(sections[2].items.map((i) => i.label)).toEqual(['Repos']);
  });

  it('lights exactly one Local row per machine screen', () => {
    for (const path of ['/machine', '/machine/start', '/machine/sessions']) {
      const lit = sections.flatMap((s) => s.items).filter((i) => isCurrentItem(i, path));
      expect(lit.map((i) => i.path)).toEqual([path]);
    }
  });
});

describe('totalOpenPrs', () => {
  it('reads the PRs item wherever it lives', () => {
    expect(totalOpenPrs(buildNavSections(3))).toBe(3);
    expect(totalOpenPrs(buildNavSections(0))).toBe(0);
  });
});
