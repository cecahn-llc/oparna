import { describe, expect, it } from 'vitest';

import { avatarClassName, avatarStyles, initialsFor } from './owner';

/**
 * `initialsFor` used to exist three times over — in the list, the sheet and the picker — which is
 * three chances for the same person to be identified three ways. It is asserted here once, in the
 * one place that now defines it.
 */
describe('initialsFor', () => {
  it('reads a display name as initials, which is the case it exists for', () => {
    expect(initialsFor('alice', 'Alice Liddell')).toBe('AL');
    expect(initialsFor('x', 'Ada Byron King')).toBe('AK');
  });

  it('falls back to the first two letters of the login, which is NOT initials', () => {
    // This is the fallback #21 was filed over: of the three people in the live mirror only one has
    // a display name, so the other two render as characters from a username and identify nobody.
    // Kept because it is still what shows before a person's picture has been mirrored.
    expect(initialsFor('cecahn', null)).toBe('CE');
    expect(initialsFor('alice', null)).toBe('AL');
  });

  it('uses a single-word display name over the login', () => {
    expect(initialsFor('someone', 'Prince')).toBe('PR');
  });

  it('never returns an empty label, however unusable the login', () => {
    expect(initialsFor('-', null)).toBe('??');
    expect(initialsFor('', null)).toBe('??');
  });

  it('ignores stray whitespace rather than reading it as a word', () => {
    expect(initialsFor('x', '   ')).toBe('X');
    expect(initialsFor('alice', '  Alice   Liddell  ')).toBe('AL');
  });
});

describe('avatarClassName', () => {
  it('is stable and safe for a CSS selector', () => {
    expect(avatarClassName('alice')).toBe('av-alice');
    expect(avatarClassName('Some-User')).toBe('av-some-user');
  });

  it('never starts with a digit, which a bare login could', () => {
    expect(avatarClassName('7zip')).toBe('av-7zip');
  });
});

/**
 * The dedup is the reason inlining the bytes is affordable at all. Sending each picture once per
 * ROW would be 66 copies of three images in the live mirror; once per PERSON is three.
 */
describe('avatarStyles', () => {
  const dk = { login: 'alice', avatar: 'data:image/png;base64,AAA' };
  const ce = { login: 'cecahn', avatar: 'data:image/png;base64,BBB' };

  it('declares one rule per person however many rows show them', () => {
    const css = avatarStyles([dk, dk, dk, ce, dk]);

    expect(css.match(/av-alice/g)).toHaveLength(1);
    expect(css.match(/av-cecahn/g)).toHaveLength(1);
  });

  it('emits a rule that actually carries the bytes', () => {
    expect(avatarStyles([dk])).toBe('.av-alice{background-image:url("data:image/png;base64,AAA")}');
  });

  it('skips anyone with no mirrored picture, so the square shows instead', () => {
    expect(avatarStyles([{ login: 'nobody', avatar: null }])).toBe('');
  });

  it('tolerates the absent owners a list is full of', () => {
    // Most rows have no owner at all — 91 of 157 in the live mirror — so nulls are the common case
    // rather than an edge one.
    expect(avatarStyles([null, undefined, dk, null])).toContain('av-alice');
    expect(avatarStyles([null, undefined])).toBe('');
  });

  it('produces nothing at all for an empty list', () => {
    expect(avatarStyles([])).toBe('');
  });
});
