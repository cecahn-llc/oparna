import { describe, expect, it } from 'vitest';

process.env.DATABASE_URL = ':memory:';
process.env.GITHUB_TOKEN ??= 'test-token';
process.env.DEV_BASE_URL ??= 'test.invalid';

const { authorOf } = await import('./list');

/** #50: a PR row always names an author, and never leans on a picture it may not have yet. */
describe('authorOf', () => {
  it('names the author, with initials standing in until the picture is mirrored', () => {
    expect(authorOf('alice')).toEqual({
      login: 'alice',
      initials: 'AL',
      avatar: null,
    });
  });

  it('shows a deleted account as ghost, as GitHub does', () => {
    expect(authorOf(null)).toEqual({ login: 'ghost', initials: 'GH', avatar: null });
  });
});
