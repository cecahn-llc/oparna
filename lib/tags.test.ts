import { describe, expect, it } from 'vitest';

import { hasLabel, parseTags, tagsFor, withLabel } from './tags';

describe('tags', () => {
  it('reads Later and Discuss off labels, case-insensitively, after In progress', () => {
    expect(tagsFor(['bug', 'Discuss', 'later'], true)).toEqual(['in-progress', 'later', 'discuss']);
    expect(tagsFor(['bug'], false)).toEqual([]);
  });

  it('adds and removes only its own label', () => {
    expect(withLabel(['bug'], 'later', true)).toEqual(['bug', 'later']);
    expect(withLabel(['bug', 'Later'], 'later', false)).toEqual(['bug']);
    expect(hasLabel(['LATER'], 'later')).toBe(true);
  });

  it('keeps only known tag keys from the URL', () => {
    expect(parseTags(['discuss', 'nonsense', 'discuss'])).toEqual(['discuss']);
  });
});
