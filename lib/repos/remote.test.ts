import { describe, expect, it } from 'vitest';

import { parseGitHubRemote } from './remote';

describe('parseGitHubRemote', () => {
  it.each([
    ['git@github.com:cecahn-llc/oparna.git', 'cecahn-llc/oparna'],
    ['git@github.com:cecahn-llc/oparna', 'cecahn-llc/oparna'],
    ['ssh://git@github.com/octo-org/tools.git', 'octo-org/tools'],
    ['ssh://git@github.com:22/octo-org/tools', 'octo-org/tools'],
    ['https://github.com/alice/dotfiles.git', 'alice/dotfiles'],
    ['https://github.com/alice/dotfiles', 'alice/dotfiles'],
    ['https://github.com/alice/dotfiles/', 'alice/dotfiles'],
    ['https://x-access-token:abc@github.com/o/r.git', 'o/r'],
    ['  https://GitHub.com/o/my_repo.js  \n', 'o/my_repo.js'],
  ])('reads %s as %s', (url, expected) => {
    expect(parseGitHubRemote(url)).toBe(expected);
  });

  it.each([
    '',
    'git@gitlab.com:o/r.git',
    'https://gitlab.com/o/r',
    'https://github.com/o',
    'https://github.com/o/r/tree/main',
    '/Users/me/code/r',
    'file:///Users/me/code/r',
    'not a url',
  ])('rejects %j', (url) => {
    expect(parseGitHubRemote(url)).toBeNull();
  });
});
