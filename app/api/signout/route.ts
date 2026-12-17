import { NextResponse } from 'next/server';

import { SESSION_COOKIE } from '@/lib/auth';

/**
 * Sign this browser out. Gated like everything else, so only a signed-in browser reaches it.
 * The redirect is relative for the same reason as sign-in's: a route handler's own URL says localhost.
 */
export async function POST() {
  const response = new NextResponse(null, { status: 303, headers: { location: '/signin' } });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
