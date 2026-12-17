/**
 * Startup probe.
 *
 * The failure this exists to prevent is silence: a missing or under-scoped credential produces an
 * empty list several screens later with nothing to point at. So we check at boot, make one real
 * read, and name the specific thing that is wrong.
 *
 * Since #75 oparna reads repos, not boards, so the only scope it needs is `repo`. The scope header
 * says what the token claims; the `viewer` read proves it actually works. A fine-grained token sends
 * no scope header at all, which is a warning ("can't verify"), not a failure — the read decides.
 */

import { githubToken, NoCredentialError, type TokenSource } from '../env';
import { GitHubError, graphql, tokenScopes } from './client';

/** `repo` covers issues and PRs, public and private. Boards (`project`) are no longer read. */
const REQUIRED_SCOPES = ['repo'] as const;

export type ProbeResult = {
  ok: boolean;
  /** Where the token came from — null when there is none. */
  source: TokenSource | null;
  /** The account the token reads as. Null when the read failed. */
  login: string | null;
  /** Null when GitHub sent no scope header (a fine-grained token) or the probe stopped first. */
  scopes: string[] | null;
  missingScopes: string[];
  /** Worth saying, not worth failing on. */
  warnings: string[];
  problems: string[];
};

const VIEWER_QUERY = /* GraphQL */ `
  query Viewer {
    viewer {
      login
    }
  }
`;

type ViewerResponse = { viewer: { login: string } | null };

const SOURCE_WORDS: Record<TokenSource, string> = { gh: 'the `gh` login', env: 'GITHUB_TOKEN' };

function messageOf(err: unknown): string {
  return err instanceof GitHubError || err instanceof Error ? err.message : String(err);
}

/**
 * Run the probe. Never throws for a *failed* probe — it reports. Use {@link assertProbeOk} when
 * you want a hard stop.
 */
export async function probe(): Promise<ProbeResult> {
  const result: ProbeResult = {
    ok: false,
    source: null,
    login: null,
    scopes: null,
    missingScopes: [],
    warnings: [],
    problems: [],
  };

  try {
    result.source = (await githubToken()).source;
  } catch (err) {
    result.problems.push(err instanceof NoCredentialError ? err.message : messageOf(err));
    return result;
  }
  const from = SOURCE_WORDS[result.source];

  try {
    result.scopes = await tokenScopes();
  } catch (err) {
    result.problems.push(messageOf(err));
    return result;
  }

  if (result.scopes === null) {
    result.warnings.push(
      `${from} sends no x-oauth-scopes header (a fine-grained token), so its scopes can't be ` +
        'checked. Make sure it can read issues and pull requests on every repo you work in.',
    );
  } else {
    result.missingScopes = REQUIRED_SCOPES.filter((s) => !result.scopes!.includes(s));
    if (result.missingScopes.length > 0) {
      result.problems.push(
        `${from} is missing the \`repo\` scope, so private repos are unreadable. It carries: ` +
          `${result.scopes.join(', ') || '(none)'}. Run \`gh auth refresh -s repo\`` +
          (result.source === 'env' ? ', or fix GITHUB_TOKEN.' : '.'),
      );
    }
  }

  try {
    const { data } = await graphql<ViewerResponse>(VIEWER_QUERY);
    result.login = data.viewer?.login ?? null;
    if (!result.login) result.problems.push(`${from} reads as no user — GitHub returned no viewer.`);
  } catch (err) {
    result.problems.push(`Could not read GitHub with ${from}: ${messageOf(err)}`);
  }

  result.ok = result.problems.length === 0;
  return result;
}

/** Run the probe and throw a readable, specific error if anything is wrong. */
export async function assertProbeOk(): Promise<ProbeResult> {
  const result = await probe();
  if (!result.ok) {
    throw new Error(
      `oparna cannot reach GitHub as configured:\n\n` +
        result.problems.map((p) => `  • ${p}`).join('\n') +
        `\n\nSee README.md § Setup.`,
    );
  }
  return result;
}
