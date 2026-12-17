/**
 * The GitHub client.
 *
 * There is exactly one of these — inlining a fetch somewhere else is how the rate-limit accounting,
 * the error shape and the credential handling drift apart.
 *
 * The token comes from {@link githubToken}: `GITHUB_TOKEN` if set, else the `gh` login (#75). A 401
 * drops the cached token and retries once, so a rotated `gh` login heals without a restart.
 */

import { githubToken, invalidateGithubToken, type TokenSource } from '../env';

const GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';
const REST_ROOT = 'https://api.github.com/';

/**
 * Hard ceiling on any GitHub request.
 *
 * A bare `fetch` has no timeout: a hung connection hangs forever, and it does so inside the poll
 * loop where nothing is watching. A slow request is not the same as a failed one, and only the
 * second is something the app knows how to report — so make one become the other.
 */
const REQUEST_TIMEOUT_MS = 30_000;

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly errors?: unknown,
  ) {
    super(message);
    this.name = 'GitHubError';
  }
}

export type RateLimit = {
  cost: number;
  remaining: number;
  limit: number;
};

export type GraphQLResult<T> = {
  data: T;
  rateLimit?: RateLimit;
};

/**
 * One authenticated request, with the timeout every call shares and the once-only 401 retry.
 * Returns the response for the caller to interpret; throws only for a timeout or no credential.
 */
async function send(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const { token } = await githubToken();
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'oparna',
          ...(init.headers as Record<string, string> | undefined),
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // A timeout arrives as an abort, which is otherwise indistinguishable from a network error.
      // Name it, because "GitHub did not answer" and "GitHub said no" want different responses.
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new GitHubError(`GitHub did not respond within ${REQUEST_TIMEOUT_MS / 1000}s`);
      }
      throw err;
    }
    if (res.status !== 401 || attempt > 0) return res;
    invalidateGithubToken();
  }
}

/** The message for a credential GitHub still rejects after a fresh read. */
async function rejectedMessage(): Promise<string> {
  const source: TokenSource | null = await githubToken().then(
    (t) => t.source,
    () => null,
  );
  return source === 'env'
    ? 'GITHUB_TOKEN was rejected by GitHub (401) — it is invalid or revoked. Fix it in .env, or remove it to use the `gh` login.'
    : 'The `gh` login was rejected by GitHub (401). Run `gh auth login` again.';
}

type GraphQLBody<T> = {
  data?: (T & { rateLimit?: RateLimit }) | null;
  errors?: unknown;
};

/** One POST, with the HTTP-status handling every GraphQL call shares. */
async function post<T>(query: string, variables: Record<string, unknown>): Promise<GraphQLBody<T>> {
  const res = await send(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });

  if (res.status === 401) throw new GitHubError(await rejectedMessage(), 401);
  if (!res.ok) {
    throw new GitHubError(`GitHub GraphQL responded ${res.status}`, res.status);
  }

  return (await res.json()) as GraphQLBody<T>;
}

/**
 * Run a GraphQL query. Returns the data plus the rate-limit block when the query asked for one,
 * so callers can log real cost rather than trusting an estimate.
 */
export async function graphql<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GraphQLResult<T>> {
  const body = await post<T>(query, variables);

  // GraphQL reports partial failures with a 200 and an `errors` array, so a status check
  // is not enough on its own.
  if (body.errors) {
    throw new GitHubError('GitHub GraphQL returned errors', undefined, body.errors);
  }
  if (!body.data) {
    throw new GitHubError('GitHub GraphQL returned no data');
  }

  return { data: body.data, rateLimit: body.data.rateLimit ?? undefined };
}

/** One entry of a GraphQL `errors` array, reduced to what a caller can act on. */
export type PathError = {
  /** The response path, e.g. `['r3']` for an aliased repository that could not be resolved. */
  path: (string | number)[];
  /** `NOT_FOUND`, `FORBIDDEN`, … — null when GitHub gave no type. */
  type: string | null;
  message: string;
};

export type PartialResult<T> = GraphQLResult<T> & { errors: PathError[] };

/** Exported for testing: turn a raw `errors` array into path errors. */
export function toPathErrors(raw: unknown): PathError[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((e) => {
    const err = (e ?? {}) as { path?: unknown; type?: unknown; message?: unknown };
    return {
      path: Array.isArray(err.path) ? (err.path as (string | number)[]) : [],
      type: typeof err.type === 'string' ? err.type : null,
      message: typeof err.message === 'string' ? err.message : 'unknown GraphQL error',
    };
  });
}

/**
 * Run a query whose parts may fail independently (#70).
 *
 * A batch of aliased `repository(...)` fields is one request, and one renamed or now-private repo
 * answers `NOT_FOUND` with its alias nulled while every other alias is fine. `graphql()` throws the
 * whole response away on any error; this keeps the data and hands back the per-path errors, so the
 * caller can blame exactly the repo that failed.
 *
 * It still throws when there is no data at all — a malformed query, or an error with no path, is
 * not partial.
 */
export async function graphqlPartial<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<PartialResult<T>> {
  const body = await post<T>(query, variables);
  const errors = toPathErrors(body.errors);

  if (!body.data) {
    throw new GitHubError(
      errors[0]?.message ? `GitHub GraphQL: ${errors[0].message}` : 'GitHub GraphQL returned no data',
      undefined,
      body.errors,
    );
  }
  // An error with no path is about the whole document, not one alias of it.
  const global = errors.find((e) => e.path.length === 0);
  if (global) throw new GitHubError(`GitHub GraphQL: ${global.message}`, undefined, body.errors);

  return { data: body.data, rateLimit: body.data.rateLimit ?? undefined, errors };
}

/**
 * The scopes the token actually carries.
 *
 * GitHub exposes these only as a response header on the REST API, and only for OAuth and classic
 * tokens — `gh`'s login sends it, a fine-grained token does not. Returns null when the header is
 * absent: "can't tell", not "has none".
 */
export async function tokenScopes(): Promise<string[] | null> {
  const res = await send(REST_ROOT);

  if (res.status === 401) throw new GitHubError(await rejectedMessage(), 401);
  if (!res.ok) {
    throw new GitHubError(`GitHub REST responded ${res.status}`, res.status);
  }

  const header = res.headers.get('x-oauth-scopes');
  if (header === null) return null;
  return header
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * One REST write (#72) — for the few things GraphQL cannot do, such as creating a label.
 *
 * Returns the status and parsed body rather than throwing on a non-2xx, because a caller like
 * `ensureLabel` has a status it treats as success (422 "already exists"). A 401 still throws, with
 * the same words as every other call.
 */
export async function restPost<T = unknown>(
  path: string,
  body: Record<string, unknown>,
): Promise<{ status: number; data: T | null }> {
  const res = await send(`${REST_ROOT}${path.replace(/^\//, '')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new GitHubError(await rejectedMessage(), 401);
  const data = (await res.json().catch(() => null)) as T | null;
  return { status: res.status, data };
}
