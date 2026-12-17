import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({
  graphql: vi.fn(),
  restPost: vi.fn(),
  GitHubError: class GitHubError extends Error {},
}));

import { graphql, restPost } from './client';
import { ensureLabel, forgetLabel, setAssignees } from './mutations';

const mockGraphql = vi.mocked(graphql);
const mockRest = vi.mocked(restPost);

type Call = { query: string; variables: Record<string, unknown> };

describe('setAssignees', () => {
  beforeEach(() => {
    mockGraphql.mockReset();
  });

  function mockUsers() {
    const calls: Call[] = [];
    mockGraphql.mockImplementation(async (query: string, variables = {}) => {
      calls.push({ query, variables });
      if (query.includes('UserIds')) {
        const logins = variables.logins as string[];
        return { data: { nodes: logins.map((login) => ({ id: `id-${login}`, login })) } } as never;
      }
      return { data: {} } as never;
    });
    return calls;
  }

  it('does nothing when the set is unchanged', async () => {
    const calls = mockUsers();

    await setAssignees('issue-1', ['alice'], ['alice']);

    expect(calls).toHaveLength(0);
  });

  it('removes before it adds', async () => {
    const calls = mockUsers();

    await setAssignees('issue-1', ['alice'], ['bob']);

    const mutations = calls.filter((c) => c.query.includes('Assignees') && !c.query.includes('UserIds'));
    expect(mutations[0].query).toContain('UnsetAssignees');
    expect(mutations[1].query).toContain('SetAssignees');
  });

  it('clears an assignee without adding one', async () => {
    const calls = mockUsers();

    await setAssignees('issue-1', ['alice'], []);

    const mutations = calls.filter((c) => c.query.includes('Assignees') && !c.query.includes('UserIds'));
    expect(mutations).toHaveLength(1);
    expect(mutations[0].query).toContain('UnsetAssignees');
    expect(mutations[0].variables.assigneeIds).toEqual(['id-alice']);
  });
});

describe('ensureLabel (#72)', () => {
  beforeEach(() => {
    mockGraphql.mockReset();
    mockRest.mockReset();
    forgetLabel('a/b', 'later');
  });

  /** Answer LabelId lookups from a queue of ids (null = the repo has no such label). */
  function labelLookups(...ids: (string | null)[]) {
    mockGraphql.mockImplementation(async () => {
      const id = ids.shift() ?? null;
      return { data: { repository: { label: id ? { id } : null } } } as never;
    });
  }

  it('uses the existing label, and looks it up once per repo', async () => {
    labelLookups('L_later');

    expect(await ensureLabel('a/b', 'later', 'c5def5')).toBe('L_later');
    expect(await ensureLabel('a/b', 'later', 'c5def5')).toBe('L_later');

    expect(mockGraphql).toHaveBeenCalledTimes(1);
    expect(mockRest).not.toHaveBeenCalled();
  });

  it('creates a missing label with its colour', async () => {
    labelLookups(null);
    mockRest.mockResolvedValue({ status: 201, data: { node_id: 'L_new' } });

    expect(await ensureLabel('a/b', 'later', 'c5def5')).toBe('L_new');
    expect(mockRest).toHaveBeenCalledWith('repos/a/b/labels', { name: 'later', color: 'c5def5' });
  });

  it('takes "already exists" as success and reads the id again', async () => {
    labelLookups(null, 'L_raced');
    mockRest.mockResolvedValue({ status: 422, data: { errors: [{ code: 'already_exists' }] } });

    expect(await ensureLabel('a/b', 'later', 'c5def5')).toBe('L_raced');
  });

  it('throws on any other refusal, and does not cache it', async () => {
    labelLookups(null, 'L_later');
    mockRest.mockResolvedValue({ status: 403, data: { message: 'Must have admin rights' } });

    await expect(ensureLabel('a/b', 'later', 'c5def5')).rejects.toThrow(/403/);
    expect(await ensureLabel('a/b', 'later', 'c5def5')).toBe('L_later');
  });
});
