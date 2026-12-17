/**
 * The request gate's decision, kept apart from `proxy.ts` so it is a plain function under test.
 *
 * **Everything is gated except what signing in needs.** Matching specific routes would leave the
 * next route someone adds open by default; this way a new page or server action is protected the
 * moment it exists. Server actions are POSTs to the page they live on, so the gate has to cover
 * POSTs to every page — which is also why the sign-in page itself only lets GETs through: a POST
 * there carrying a `Next-Action` header could call any action in the app.
 */

import { isValidSession } from './auth';

export type GateRequest = {
  method: string;
  pathname: string;
  /** Present when the request is a server-action call. */
  nextAction: string | null;
  /** `1` for an RSC payload request (client navigation or prefetch). */
  rsc: string | null;
  cookie: string | undefined;
};

export type GateDecision =
  | { kind: 'pass' }
  | { kind: 'misconfigured' }
  | { kind: 'signin' }
  | { kind: 'unauthorized' };

const SIGNIN_PAGE = '/signin';
const SIGNIN_POST = '/api/signin';

export function decide(req: GateRequest, token: string | null): GateDecision {
  const read = req.method === 'GET' || req.method === 'HEAD';
  const plainRead = read && !req.nextAction && !req.rsc;

  // No usable token: nothing is served, and the page says what to set.
  if (token === null) return { kind: 'misconfigured' };

  if (req.pathname === SIGNIN_PAGE && read && !req.nextAction) return { kind: 'pass' };
  if (req.pathname === SIGNIN_POST && req.method === 'POST') return { kind: 'pass' };

  if (isValidSession(req.cookie, token)) return { kind: 'pass' };

  return plainRead ? { kind: 'signin' } : { kind: 'unauthorized' };
}
