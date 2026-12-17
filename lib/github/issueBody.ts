import 'server-only';

import { graphql } from './client';

/**
 * An issue's body, rendered by GitHub, fetched when its sheet opens (#54).
 *
 * **Never mirrored.** The poll was made cheap on purpose (#46) and bodies are the heaviest thing an
 * item has; pulling ~1,200 of them to read the handful anyone opens would undo that. One request,
 * when someone is actually looking.
 */
const ISSUE_BODY = /* GraphQL */ `
  query IssueBody($id: ID!) {
    node(id: $id) {
      ... on Issue { bodyHTML }
    }
  }
`;

type IssueBodyResponse = { node: { bodyHTML?: string } | null };

export type IssueBodyResult = { ok: true; html: string } | { ok: false; error: string };

export async function fetchIssueBodyHTML(issueNodeId: string): Promise<IssueBodyResult> {
  try {
    const { data } = await graphql<IssueBodyResponse>(ISSUE_BODY, { id: issueNodeId });
    return { ok: true, html: data.node?.bodyHTML ?? '' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
