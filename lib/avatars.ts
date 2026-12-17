import 'server-only';

import { eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import { avatars, issueAssignees, issues } from '@/db/schema';

/**
 * Avatar bytes, mirrored locally.
 *
 * **Why the bytes and not the URL.** The list renders from the mirror so that it is complete and
 * instant with no network — that is a product promise, not a nicety, and it is the objection the
 * shipped code raised against avatars in the first place ("do not need a network round-trip to
 * render"). #21 chose the face anyway, which makes this the price: an avatar loaded from
 * `avatars.githubusercontent.com` would be the first thing in the list to break that promise, and a
 * cold offline start would paint rows with holes in them.
 *
 * **Keyed by person, fetched once.** Three people account for every assigned item in the live
 * mirror, so this is a handful of small images however many rows show them.
 *
 * **Best-effort, and never in front of a render.** It runs from `refreshForView` only, which is
 * always called inside `after()` — so nobody is ever waiting on it. It is deliberately NOT run from
 * `reconcileAll`, because that is awaited by the header's refresh action: a hung picture host would
 * hold the spinner open, which is the "no UI path waits on the network" rule failing in a new
 * costume. A failure leaves the previous bytes in place and the row falls back to the two-letter
 * square — the list is never held up and never blanks for want of a picture.
 */

/**
 * Ceiling on a stored picture.
 *
 * `avatarUrl(size: 64)` asks GitHub for 64px, which is 18px at the densest phone scale we draw for,
 * so a real avatar is a few kilobytes. This is not a size preference — it is a refusal: anything
 * wildly bigger means the URL is not serving what we think it is, and a multi-megabyte blob
 * base64-inlined into every list render is worse than no picture.
 */
const MAX_BYTES = 256 * 1024;

/**
 * Hard ceiling on an avatar request — the same rule `lib/github/client.ts` states for the API.
 *
 * A bare `fetch` has no timeout, and this one runs inside the poll loop where nothing is watching.
 * It is not routed through the GitHub client because it is a different thing: an unauthenticated
 * GET to a CDN host, carrying no token and costing no rate-limit points, so the accounting that
 * makes the client worth having does not apply. The timeout rule does, so it is honoured here.
 *
 * Shorter than the API's 30s: nothing is waiting on a picture, and a slow one should give up early
 * and let the next pass try rather than hold a pass open.
 */
const REQUEST_TIMEOUT_MS = 8_000;

/**
 * How long to leave a login alone after a failed fetch.
 *
 * Without this, a picture that can never be fetched — a deleted account, a blocked host, a bad
 * content type — is retried on *every page load*, forever, because nothing is recorded on failure
 * and `wanted()` re-derives the same answer each time. That is the identical shape of the
 * no-backoff bug the first review caught in the poller (a board that had never once succeeded was
 * retried every 60s indefinitely), and it deserves the same floor.
 *
 * In-process rather than a column: this is best-effort decoration, the app is one process by
 * design, and losing the cooldown on restart costs one extra attempt.
 */
const RETRY_AFTER_FAILURE_MS = 30 * 60 * 1000;
const failedUntil = new Map<string, number>();

/** One pass at a time. Two page loads a second apart must not both fetch the same pictures. */
let inFlight = false;

type Wanted = { login: string; url: string };

/**
 * Which people need fetching, given what they currently serve and what we already hold.
 *
 * **One person can legitimately carry several URLs at once.** A poll rewrites assignees board by
 * board, so mid-pass the same login has the old URL on the items already refreshed and the new one
 * on the rest. Comparing what we hold against a single row therefore finds a mismatch on every
 * pass — and because which row is read first is not fixed, the two URLs alternate and it re-fetches
 * forever instead of converging.
 *
 * So the question asked is "do we hold a picture this person still serves?", not "does this row
 * match?". Pure and exported because that distinction is the whole of the bug, and it is far easier
 * to assert than to observe.
 */
export function avatarsToFetch(
  currentUrls: Map<string, string[]>,
  stored: Map<string, string>,
): Wanted[] {
  const todo: Wanted[] = [];

  for (const [login, urls] of currentUrls) {
    if (urls.length === 0) continue;
    const held = stored.get(login);
    if (held && urls.includes(held)) continue;
    // Sorted, so two passes over the same mixture agree on what to fetch instead of alternating.
    todo.push({ login, url: [...urls].sort()[0] });
  }

  return todo;
}

async function wanted(): Promise<Wanted[]> {
  const assigned = await db
    .selectDistinct({ login: issueAssignees.login, url: issueAssignees.avatarUrl })
    .from(issueAssignees);

  // PR authors too (#50) — the same person, keyed the same way, so an author who is also an assignee
  // somewhere is fetched once. Every mirrored PR counts: since #70 the mirror prunes what leaves the
  // Done window, so a stale URL cannot linger in the mix for long.
  const authored = await db
    .selectDistinct({ login: issues.author, url: issues.authorAvatarUrl })
    .from(issues)
    .where(eq(issues.kind, 'PullRequest'));

  const urlsOf = new Map<string, string[]>();
  for (const row of [...assigned, ...authored]) {
    if (!row.login) continue;
    if (!row.url) continue;
    urlsOf.set(row.login, [...(urlsOf.get(row.login) ?? []), row.url]);
  }
  if (urlsOf.size === 0) return [];

  const have = await db
    .select({ login: avatars.login, url: avatars.url })
    .from(avatars)
    .where(inArray(avatars.login, [...urlsOf.keys()]));

  return avatarsToFetch(urlsOf, new Map(have.map((h) => [h.login, h.url])));
}

/**
 * Fetch and store whatever is missing or stale.
 *
 * Returns how many were mirrored, for the poll log. Every failure is swallowed per person rather
 * than per pass, so one unreachable avatar cannot cost the other two.
 */
export async function mirrorAvatars(): Promise<number> {
  if (inFlight) return 0;
  inFlight = true;

  try {
    const at = Date.now();
    const todo = (await wanted()).filter((w) => (failedUntil.get(w.login) ?? 0) <= at);
    if (todo.length === 0) return 0;

    const now = Math.floor(at / 1000);
    let stored = 0;

    for (const { login, url } of todo) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) {
          failedUntil.set(login, at + RETRY_AFTER_FAILURE_MS);
          continue;
        }

        // Checked BEFORE the body is read. Reading first and rejecting after would buffer the
        // whole thing into memory, which is the cost the ceiling exists to refuse.
        const declared = Number(response.headers.get('content-length') ?? 0);
        if (declared > MAX_BYTES) {
          failedUntil.set(login, at + RETRY_AFTER_FAILURE_MS);
          continue;
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
          failedUntil.set(login, at + RETRY_AFTER_FAILURE_MS);
          continue;
        }

        const contentType = imageTypeOf(response.headers.get('content-type'));

        await db
          .insert(avatars)
          .values({ login, url, bytes: buffer, contentType, fetchedAt: now })
          .onConflictDoUpdate({
            target: avatars.login,
            set: { url, bytes: buffer, contentType, fetchedAt: now },
          });

        failedUntil.delete(login);
        stored += 1;
      } catch {
        // Leave whatever was there, and stand off. A person whose picture cannot be fetched keeps
        // their previous one, or falls back to the square — neither is a reason to fail the pass,
        // and neither is a reason to ask again on the very next render.
        failedUntil.set(login, at + RETRY_AFTER_FAILURE_MS);
      }
    }

    return stored;
  } finally {
    inFlight = false;
  }
}

/**
 * The media type to store, from the one a remote host claimed.
 *
 * **Not the header verbatim.** This value is interpolated into a `data:` URI which the page splices
 * into a raw `<style>` block, so it reaches an HTML sink — a media type carrying a quote or a
 * closing tag would break out of the declaration. The bytes themselves are base64 and cannot; the
 * type can. GitHub is not going to do this, but "a third party is well behaved" is not the property
 * to rely on when the alternative is an allowlist.
 */
export function imageTypeOf(header: string | null): string {
  const type = (header ?? '').split(';')[0].trim().toLowerCase();
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type) ? type : 'image/png';
}

/**
 * Every mirrored avatar as a data URI, keyed by login.
 *
 * A data URI rather than a URL to a route handler, because the criterion is that a cold start with
 * no network paints every row complete with nothing appearing afterwards. A local `/avatars/…`
 * request would still resolve after the HTML, which is a hole that fills in — smaller than a remote
 * one, but the same shape. Inlined bytes are in the first paint by construction.
 *
 * The caller declares each one ONCE in a stylesheet rather than per row (see `avatarStyles`), so a
 * hundred rows showing three people cost three pictures, not a hundred.
 */
export async function mirroredAvatars(logins: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(logins)].filter(Boolean);
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ login: avatars.login, bytes: avatars.bytes, contentType: avatars.contentType })
    .from(avatars)
    .where(inArray(avatars.login, unique));

  return new Map(
    rows.map((r) => [
      r.login,
      `data:${r.contentType};base64,${Buffer.from(r.bytes as Buffer).toString('base64')}`,
    ]),
  );
}
