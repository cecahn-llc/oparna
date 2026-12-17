import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE, checkToken } from '@/lib/auth';
import { decide } from '@/lib/gate';

/**
 * The request gate: every page, server action and data request must carry the sign-in cookie.
 * The decision lives in `lib/gate.ts`; this file only turns it into a response.
 */
export function proxy(request: NextRequest) {
  const check = checkToken();
  const decision = decide(
    {
      method: request.method,
      pathname: request.nextUrl.pathname,
      nextAction: request.headers.get('next-action'),
      rsc: request.headers.get('rsc'),
      cookie: request.cookies.get(SESSION_COOKIE)?.value,
    },
    check.ok ? check.token : null,
  );

  switch (decision.kind) {
    case 'pass':
      return NextResponse.next();
    case 'misconfigured':
      return new NextResponse(
        `oparna is not serving: ${check.ok ? '' : check.problem}\n`,
        { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } },
      );
    case 'signin': {
      const url = request.nextUrl.clone();
      url.pathname = '/signin';
      url.search = '';
      const next = request.nextUrl.pathname + request.nextUrl.search;
      if (next !== '/') url.searchParams.set('next', next);
      return NextResponse.redirect(url);
    }
    case 'unauthorized':
      return new NextResponse(null, { status: 401 });
  }
}

export const config = {
  // Static build output and the favicon need no sign-in; everything else goes through the gate.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
