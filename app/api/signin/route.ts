import { NextResponse, type NextRequest } from 'next/server';

import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  checkToken,
  isHttps,
  isRightToken,
  safeNext,
  sessionValue,
} from '@/lib/auth';

/** How long a wrong token waits before the answer. Slows guessing; a person never notices. */
const WRONG_TOKEN_DELAY_MS = 500;

/**
 * A 303 to a path on this site. Relative on purpose: behind `next start` a route handler's own URL
 * says `localhost`, so an absolute redirect built from it would send a phone to itself.
 */
function seeOther(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { location: path } });
}

/**
 * The sign-in form's target. A route handler rather than a server action on purpose: the gate
 * lets this one POST through unsigned, and a route handler can't be made to run any other action.
 */
export async function POST(request: NextRequest) {
  const check = checkToken();
  if (!check.ok) return new NextResponse(check.problem, { status: 503 });

  const form = await request.formData().catch(() => null);
  const next = safeNext(form?.get('next'));

  if (!isRightToken(form?.get('token'), check.token)) {
    await new Promise((res) => setTimeout(res, WRONG_TOKEN_DELAY_MS));
    const params = new URLSearchParams({ error: '1' });
    if (next !== '/') params.set('next', next);
    return seeOther(`/signin?${params}`);
  }

  const response = seeOther(next);
  response.cookies.set(SESSION_COOKIE, sessionValue(check.token), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE,
    // A Secure cookie is never sent back over plain HTTP, which would make sign-in loop forever on
    // a LAN address. So it is Secure exactly when the request came in over HTTPS.
    secure: isHttps(request.url, request.headers.get('x-forwarded-proto')),
  });
  return response;
}
