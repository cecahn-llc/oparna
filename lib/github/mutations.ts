/**
 * Every write oparna makes to GitHub.
 *
 * There is exactly one of these, for the same reason there is exactly one `client.ts`: a mutation
 * inlined somewhere else is how the error shape and the rate-limit accounting drift apart.
 *
 * **Mutations here do not report their cost.** `rateLimit` is a field on `Query` and does not exist
 * on `Mutation`, so a write cannot measure itself. Writes are rare and user-initiated — a tap at a
 * time, not a poll loop — so this costs nothing in practice.
 */

import { GitHubError, graphql, restPost } from './client';

/* ────────────────────────────────────  assignees  ──────────────────────────────────── */

const USER_IDS = /* GraphQL */ `
  query UserIds($logins: [String!]!) {
    rateLimit { cost remaining limit }
    nodes: users(logins: $logins) { id login }
  }
`;

const SET_ASSIGNEES = /* GraphQL */ `
  mutation SetAssignees($assignableId: ID!, $assigneeIds: [ID!]!) {
    addAssigneesToAssignable(input: { assignableId: $assignableId, assigneeIds: $assigneeIds }) {
      assignable { ... on Issue { id } ... on PullRequest { id } }
    }
  }
`;

const UNSET_ASSIGNEES = /* GraphQL */ `
  mutation UnsetAssignees($assignableId: ID!, $assigneeIds: [ID!]!) {
    removeAssigneesFromAssignable(
      input: { assignableId: $assignableId, assigneeIds: $assigneeIds }
    ) {
      assignable { ... on Issue { id } ... on PullRequest { id } }
    }
  }
`;

type UserIdsResponse = { nodes: ({ id: string; login: string } | null)[] };

/** Logins → node ids. The assignee mutations take ids; every UI surface speaks logins. */
export async function resolveUserIds(logins: string[]): Promise<Map<string, string>> {
  if (logins.length === 0) return new Map();

  const { data } = await graphql<UserIdsResponse>(USER_IDS, { logins });
  return new Map(
    data.nodes.filter((n): n is { id: string; login: string } => n !== null).map((n) => [n.login, n.id]),
  );
}

/**
 * Make the assignee set exactly `logins`.
 *
 * Add-and-remove rather than a single "set" mutation, because GitHub offers no such mutation.
 * Removal runs first: adding then removing could momentarily exceed the assignee cap on an issue
 * that is already at it, and fail for a reason that has nothing to do with what was asked.
 */
export async function setAssignees(
  assignableId: string,
  current: string[],
  next: string[],
): Promise<void> {
  const toRemove = current.filter((l) => !next.includes(l));
  const toAdd = next.filter((l) => !current.includes(l));
  if (toRemove.length === 0 && toAdd.length === 0) return;

  const ids = await resolveUserIds([...new Set([...toRemove, ...toAdd])]);

  const idsFor = (logins: string[]) =>
    logins.map((l) => ids.get(l)).filter((id): id is string => id !== undefined);

  const removeIds = idsFor(toRemove);
  if (removeIds.length > 0) {
    await graphql(UNSET_ASSIGNEES, { assignableId, assigneeIds: removeIds });
  }

  const addIds = idsFor(toAdd);
  if (addIds.length > 0) {
    await graphql(SET_ASSIGNEES, { assignableId, assigneeIds: addIds });
  }
}

/* ───────────────────────────────  closing and reopening  ─────────────────────────────── */

/**
 * Open/closed is the **issue's** own state. A Projects board that holds the issue may move its
 * status in response — that is the board's workflow, not ours.
 */
const CLOSE_ISSUE = /* GraphQL */ `
  mutation CloseIssue($issueId: ID!, $stateReason: IssueClosedStateReason!) {
    closeIssue(input: { issueId: $issueId, stateReason: $stateReason }) {
      issue { id }
    }
  }
`;

const REOPEN_ISSUE = /* GraphQL */ `
  mutation ReopenIssue($issueId: ID!) {
    reopenIssue(input: { issueId: $issueId }) {
      issue { id }
    }
  }
`;

/** `COMPLETED` is done; `NOT_PLANNED` is won't-do — the distinction `CLOSED` alone loses. */
export type CloseReason = 'COMPLETED' | 'NOT_PLANNED';

export async function closeIssue(issueId: string, reason: CloseReason): Promise<void> {
  await graphql(CLOSE_ISSUE, { issueId, stateReason: reason });
}

export async function reopenIssue(issueId: string): Promise<void> {
  await graphql(REOPEN_ISSUE, { issueId });
}

/* ──────────────────────────────────  creating  ────────────────────────────────── */

const REPO_ID = /* GraphQL */ `
  query RepoId($owner: String!, $name: String!) {
    rateLimit { cost remaining limit }
    repository(owner: $owner, name: $name) { id }
  }
`;

const CREATE_ISSUE = /* GraphQL */ `
  mutation CreateIssue($repositoryId: ID!, $title: String!, $body: String) {
    createIssue(input: { repositoryId: $repositoryId, title: $title, body: $body }) {
      issue { id number url title }
    }
  }
`;

type RepoIdResponse = { repository: { id: string } | null };
type CreateIssueResponse = {
  createIssue: { issue: { id: string; number: number; url: string; title: string } | null };
};

/** `owner/name` → repository node id. Capture speaks repo names; `createIssue` needs an id. */
export async function repositoryId(repo: string): Promise<string> {
  const [owner, name] = repo.split('/');
  if (!owner || !name) throw new GitHubError(`"${repo}" is not owner/name`);

  const { data } = await graphql<RepoIdResponse>(REPO_ID, { owner, name });
  if (!data.repository) throw new GitHubError(`repository ${repo} not found, or not visible`);

  return data.repository.id;
}

/** Create an issue in a repo. */
export async function createIssue(
  repositoryId: string,
  title: string,
  body?: string,
): Promise<{ nodeId: string; number: number; url: string; title: string }> {
  const { data } = await graphql<CreateIssueResponse>(CREATE_ISSUE, {
    repositoryId,
    title,
    body: body ?? null,
  });

  const issue = data.createIssue.issue;
  if (!issue) throw new GitHubError('createIssue returned no issue');

  return { nodeId: issue.id, number: issue.number, url: issue.url, title: issue.title };
}

/* ────────────────────────────────────  labels (#72)  ──────────────────────────────────── */

const LABEL_ID = /* GraphQL */ `
  query LabelId($owner: String!, $name: String!, $label: String!) {
    rateLimit { cost remaining limit }
    repository(owner: $owner, name: $name) { label(name: $label) { id } }
  }
`;

const ADD_LABELS = /* GraphQL */ `
  mutation AddLabels($labelableId: ID!, $labelIds: [ID!]!) {
    addLabelsToLabelable(input: { labelableId: $labelableId, labelIds: $labelIds }) {
      clientMutationId
    }
  }
`;

const REMOVE_LABELS = /* GraphQL */ `
  mutation RemoveLabels($labelableId: ID!, $labelIds: [ID!]!) {
    removeLabelsFromLabelable(input: { labelableId: $labelableId, labelIds: $labelIds }) {
      clientMutationId
    }
  }
`;

type LabelIdResponse = { repository: { label: { id: string } | null } | null };

/**
 * Label ids, per `owner/name` and label, for the life of the process — a label's id does not change,
 * and a bulk tag across five issues in one repo should look it up once. Promises, not ids, so a
 * second write arriving mid-lookup shares the first rather than racing it into a duplicate create.
 */
const labelIds: Map<string, Promise<string>> = ((
  globalThis as { __oparnaLabelIds?: Map<string, Promise<string>> }
).__oparnaLabelIds ??= new Map());

async function lookupLabelId(repo: string, label: string): Promise<string | null> {
  const [owner, name] = repo.split('/');
  const { data } = await graphql<LabelIdResponse>(LABEL_ID, { owner, name, label });
  if (!data.repository) throw new GitHubError(`repository ${repo} not found, or not visible`);
  return data.repository.label?.id ?? null;
}

/**
 * The node id of `label` in `repo`, creating the label first if the repo has none by that name.
 *
 * Create-then-tolerate: a 422 `already_exists` means someone (or a parallel write) made it between
 * our look and our create, which is success — so the id is simply read again.
 */
export async function ensureLabel(repo: string, label: string, color: string): Promise<string> {
  const key = `${repo}\u0000${label.toLowerCase()}`;
  const cached = labelIds.get(key);
  if (cached) return cached;

  const pending = (async () => {
    const [owner, name] = repo.split('/');
    if (!owner || !name) throw new GitHubError(`"${repo}" is not owner/name`);

    const existing = await lookupLabelId(repo, label);
    if (existing) return existing;

    const { status, data } = await restPost<{
      node_id?: string;
      errors?: { code?: string }[];
      message?: string;
    }>(`repos/${owner}/${name}/labels`, { name: label, color });
    if (status === 201 && data?.node_id) return data.node_id;

    const exists = status === 422 && (data?.errors ?? []).some((e) => e.code === 'already_exists');
    if (exists) {
      const again = await lookupLabelId(repo, label);
      if (again) return again;
    }
    throw new GitHubError(
      `could not create label "${label}" in ${repo} (${status}${data?.message ? `: ${data.message}` : ''})`,
      status,
    );
  })();

  labelIds.set(key, pending);
  // A failure is not cached: the next attempt looks again rather than repeating a stale refusal.
  pending.catch(() => labelIds.delete(key));
  return pending;
}

/** Drop a cached label id — after a write that used it failed, in case the label was deleted. */
export function forgetLabel(repo: string, label: string): void {
  labelIds.delete(`${repo}\u0000${label.toLowerCase()}`);
}

export async function addLabels(labelableId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await graphql(ADD_LABELS, { labelableId, labelIds: ids });
}

export async function removeLabels(labelableId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await graphql(REMOVE_LABELS, { labelableId, labelIds: ids });
}
