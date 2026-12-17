import { afterEach, describe, expect, it } from 'vitest';

import { githubToken, invalidateGithubToken, readEnv, resetEnvCache } from './env';

describe('the GitHub credential (#75)', () => {
  const saved = process.env.GITHUB_TOKEN;
  afterEach(() => {
    if (saved === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = saved;
    invalidateGithubToken();
    resetEnvCache();
  });

  it('prefers GITHUB_TOKEN over the gh login, and says so', async () => {
    process.env.GITHUB_TOKEN = '  env-token  ';
    invalidateGithubToken();
    expect(await githubToken()).toEqual({ token: 'env-token', source: 'env' });
  });

  it('re-resolves after invalidation, so a changed credential is picked up', async () => {
    process.env.GITHUB_TOKEN = 'first';
    invalidateGithubToken();
    expect((await githubToken()).token).toBe('first');
    process.env.GITHUB_TOKEN = 'second';
    expect((await githubToken()).token).toBe('first');
    invalidateGithubToken();
    expect((await githubToken()).token).toBe('second');
  });

  it('does not need a token to read the rest of the env', () => {
    delete process.env.GITHUB_TOKEN;
    process.env.DEV_BASE_URL = 'host.example';
    resetEnvCache();
    expect(readEnv().devBaseUrl).toBe('host.example');
  });
});
