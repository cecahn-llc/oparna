import { describe, expect, it } from 'vitest';

import { checkToken, isHttps, isRightToken, isValidSession, safeNext, sessionValue } from './auth';
import { decide, type GateRequest } from './gate';

const TOKEN = 'x'.repeat(40);

describe('checkToken', () => {
  it('refuses a missing token and names the setting', () => {
    const r = checkToken(undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toMatch(/OPARNA_TOKEN is not set/);
  });

  it('refuses a short token and says the minimum', () => {
    const r = checkToken('short');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toMatch(/at least 32/);
  });

  it('accepts a long enough token, trimmed', () => {
    expect(checkToken(`  ${TOKEN}\n`)).toEqual({ ok: true, token: TOKEN });
  });
});

describe('sessions', () => {
  it('accepts the cookie derived from the current token', () => {
    expect(isValidSession(sessionValue(TOKEN), TOKEN)).toBe(true);
  });

  it('rejects an old cookie once the token changes', () => {
    expect(isValidSession(sessionValue(TOKEN), 'y'.repeat(40))).toBe(false);
  });

  it('rejects a missing or junk cookie', () => {
    expect(isValidSession(undefined, TOKEN)).toBe(false);
    expect(isValidSession('', TOKEN)).toBe(false);
    expect(isValidSession('junk', TOKEN)).toBe(false);
  });

  it('never puts the token itself in the cookie', () => {
    expect(sessionValue(TOKEN)).not.toContain(TOKEN);
  });
});

describe('isRightToken', () => {
  it('matches the token, ignoring surrounding whitespace', () => {
    expect(isRightToken(` ${TOKEN} `, TOKEN)).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isRightToken('nope', TOKEN)).toBe(false);
    expect(isRightToken(null, TOKEN)).toBe(false);
  });
});

describe('safeNext', () => {
  it('refuses control characters, which browsers strip from a Location before parsing it', () => {
    expect(safeNext('/\t/evil.example')).toBe('/');
    expect(safeNext('/\n/evil.example')).toBe('/');
    expect(safeNext('/issues\r\nSet-Cookie: x=1')).toBe('/');
    expect(safeNext('/a\x7f')).toBe('/');
  });

  it('keeps a path on this site', () => {
    expect(safeNext('/issues?tab=mine')).toBe('/issues?tab=mine');
  });
  it('refuses anything that could leave the site', () => {
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '', null, 'issues']) {
      expect(safeNext(bad)).toBe('/');
    }
  });
});

describe('isHttps', () => {
  it('trusts the forwarded protocol when present', () => {
    expect(isHttps('http://127.0.0.1:3939/', 'https')).toBe(true);
    expect(isHttps('https://x/', 'http')).toBe(false);
  });
  it('falls back to the URL', () => {
    expect(isHttps('https://x/', null)).toBe(true);
    expect(isHttps('http://x/', null)).toBe(false);
  });
});

describe('the gate', () => {
  const base: GateRequest = { method: 'GET', pathname: '/issues', nextAction: null, rsc: null, cookie: undefined };
  const signedIn = { ...base, cookie: sessionValue(TOKEN) };

  it('serves nothing when the token is unusable', () => {
    expect(decide(signedIn, null).kind).toBe('misconfigured');
    expect(decide({ ...base, pathname: '/signin' }, null).kind).toBe('misconfigured');
  });

  it('sends a page view without a cookie to sign-in', () => {
    expect(decide(base, TOKEN).kind).toBe('signin');
  });

  it('rejects a server action without a cookie', () => {
    expect(decide({ ...base, method: 'POST', nextAction: 'abc' }, TOKEN).kind).toBe('unauthorized');
  });

  it('rejects any non-GET without a cookie, action header or not', () => {
    expect(decide({ ...base, method: 'POST' }, TOKEN).kind).toBe('unauthorized');
    expect(decide({ ...base, method: 'DELETE' }, TOKEN).kind).toBe('unauthorized');
  });

  it('rejects an RSC request without a cookie rather than redirecting it', () => {
    expect(decide({ ...base, rsc: '1' }, TOKEN).kind).toBe('unauthorized');
  });

  it('lets the sign-in page and its form target through unsigned', () => {
    expect(decide({ ...base, pathname: '/signin' }, TOKEN).kind).toBe('pass');
    expect(decide({ ...base, pathname: '/api/signin', method: 'POST' }, TOKEN).kind).toBe('pass');
  });

  it('never runs a server action through the sign-in page unsigned', () => {
    expect(decide({ ...base, pathname: '/signin', method: 'POST', nextAction: 'abc' }, TOKEN).kind).toBe(
      'unauthorized',
    );
    expect(decide({ ...base, pathname: '/signin', nextAction: 'abc' }, TOKEN).kind).toBe('unauthorized');
  });

  it('passes everything with a valid cookie', () => {
    expect(decide(signedIn, TOKEN).kind).toBe('pass');
    expect(decide({ ...signedIn, method: 'POST', nextAction: 'abc' }, TOKEN).kind).toBe('pass');
  });

  it('does not pass sign-out unsigned', () => {
    expect(decide({ ...base, pathname: '/api/signout', method: 'POST' }, TOKEN).kind).toBe('unauthorized');
  });
});
