import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetEnvCache } from './env';
import { githubItemUrl, machineUrl } from './urls';

/**
 * The browser runs on a different machine than the code, so a `localhost` URL is dead on arrival.
 * This is the difference between the pull landing and a read-only list, which is why it is asserted
 * rather than left to discipline.
 */
describe('url building', () => {
  beforeEach(() => {
    resetEnvCache();
    process.env.DEV_BASE_URL = '100.64.0.1.sslip.io';
  });

  afterEach(() => {
    resetEnvCache();
  });

  it('builds a machine URL from DEV_BASE_URL, never localhost', () => {
    const url = machineUrl(3939, '/fixtures');
    expect(url).toBe('http://100.64.0.1.sslip.io:3939/fixtures');
    expect(url).not.toContain('localhost');
    expect(url).not.toContain('127.0.0.1');
  });

  it('tolerates a DEV_BASE_URL with a scheme or a trailing slash', () => {
    process.env.DEV_BASE_URL = 'https://100.64.0.1.sslip.io/';
    resetEnvCache();
    expect(machineUrl(3000)).toBe('http://100.64.0.1.sslip.io:3000');
  });

  it('normalises a path with or without a leading slash', () => {
    expect(machineUrl(80, 'a/b')).toBe('http://100.64.0.1.sslip.io:80/a/b');
    expect(machineUrl(80, '/a/b')).toBe('http://100.64.0.1.sslip.io:80/a/b');
  });

  it('tolerates a DEV_BASE_URL with a port', () => {
    process.env.DEV_BASE_URL = 'my-mac.example.ts.net:3939';
    resetEnvCache();
    expect(machineUrl(5173)).toBe('http://my-mac.example.ts.net:5173');
  });

  it('falls back to the host the browser used when DEV_BASE_URL is unset (#92)', () => {
    delete process.env.DEV_BASE_URL;
    resetEnvCache();
    expect(machineUrl(5173, '', '100.64.0.9:3939')).toBe('http://100.64.0.9:5173');
    expect(machineUrl(5173, '', 'my-mac.example.ts.net')).toBe('http://my-mac.example.ts.net:5173');
    expect(machineUrl(5173, '', '[fd7a::1]:3939')).toBe('http://[fd7a::1]:5173');
  });

  it('prefers DEV_BASE_URL over the request host', () => {
    expect(machineUrl(5173, '', 'elsewhere:3939')).toBe('http://100.64.0.1.sslip.io:5173');
  });

  it('uses localhost only with neither', () => {
    delete process.env.DEV_BASE_URL;
    resetEnvCache();
    expect(machineUrl(5173)).toBe('http://localhost:5173');
  });

  it('links issues and PRs to their own GitHub paths', () => {
    expect(githubItemUrl('alice/widgets', 14, 'issue')).toBe(
      'https://github.com/alice/widgets/issues/14',
    );
    expect(githubItemUrl('alice/widgets', 2, 'pull')).toBe(
      'https://github.com/alice/widgets/pull/2',
    );
  });
});
