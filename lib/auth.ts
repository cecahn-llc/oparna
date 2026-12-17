/**
 * Sign-in: one shared secret, `OPARNA_TOKEN`, and a cookie derived from it.
 *
 * oparna can read every private issue its GitHub login can, write to GitHub as that login, launch
 * Claude in auto permission mode and kill processes — and it listens on every interface. So every
 * request has to prove it knows the token. This is deliberately the smallest thing that does that:
 * no accounts, no sessions table, nothing to migrate.
 *
 * **The cookie is derived, not stored.** It is an HMAC of a fixed label under the token, so it
 * survives a restart (nothing lives in memory), and changing the token signs every device out.
 *
 * Plain `node:crypto` only — this runs in the request gate (`proxy.ts`) as well as in route handlers.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'oparna_session';
export const MIN_TOKEN_LENGTH = 32;
/** A year. Signing in on a phone should be a once-a-device thing, not a weekly chore. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 365;

const LABEL = 'oparna-session-v1';

export type TokenCheck = { ok: true; token: string } | { ok: false; problem: string };

/** Whether `OPARNA_TOKEN` is usable, and if not, the one sentence that says what to do. */
export function checkToken(raw = process.env.OPARNA_TOKEN): TokenCheck {
  const token = raw?.trim() ?? '';
  if (!token) {
    return {
      ok: false,
      problem:
        `OPARNA_TOKEN is not set. Put a random secret of at least ${MIN_TOKEN_LENGTH} characters in .env ` +
        '(for example `openssl rand -base64 32`) and restart oparna.',
    };
  }
  if (token.length < MIN_TOKEN_LENGTH) {
    return {
      ok: false,
      problem:
        `OPARNA_TOKEN is too short (${token.length} characters). Use at least ${MIN_TOKEN_LENGTH} ` +
        '(for example `openssl rand -base64 32`) and restart oparna.',
    };
  }
  return { ok: true, token };
}

/** The cookie value a signed-in browser carries for this token. */
export function sessionValue(token: string): string {
  return createHmac('sha256', token).update(LABEL).digest('base64url');
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Whether a cookie value proves the browser signed in with the current token. */
export function isValidSession(cookie: string | undefined | null, token: string): boolean {
  return !!cookie && sameString(cookie, sessionValue(token));
}

/** Whether a typed token is the configured one. Constant-time, so a guess learns nothing from timing. */
export function isRightToken(typed: unknown, token: string): boolean {
  return typeof typed === 'string' && sameString(typed.trim(), token);
}

/**
 * Where to send someone after signing in: a path on this site, or `/`.
 *
 * It comes from the query string, so `//evil.example` or `https://…` must not become an open
 * redirect. Control characters are refused too: browsers drop tabs and newlines from a Location
 * before parsing it, so `/\t/evil.example` would land on `//evil.example`, and a newline would
 * make the header itself invalid.
 */
export function safeNext(next: unknown): string {
  if (
    typeof next !== 'string' ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(next)
  ) {
    return '/';
  }
  return next;
}

/** Whether the request arrived over HTTPS — directly, or through `tailscale serve` / a proxy. */
export function isHttps(url: string, forwardedProto: string | null): boolean {
  if (forwardedProto) return forwardedProto.split(',')[0].trim() === 'https';
  return url.startsWith('https:');
}
