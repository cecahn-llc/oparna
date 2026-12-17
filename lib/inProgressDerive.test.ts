import { describe, expect, it } from 'vitest';

import {
  branchIssueNumber,
  deriveInProgress,
  parseForEachRef,
  parseWorktreeBranches,
} from './inProgressDerive';

describe('deriveInProgress', () => {
  it('marks an issue whose number leads a local branch or worktree branch', () => {
    const set = deriveInProgress({
      local: [{ repo: 'cecahn-llc/oparna', branches: ['main', '79-repos-not-boards', 'scratch-1'] }],
      openPrs: [],
    });
    expect([...set]).toEqual(['cecahn-llc/oparna#79']);
  });

  it('drops out when the branch is gone and no PR is open', () => {
    expect(deriveInProgress({ local: [{ repo: 'a/b', branches: ['main'] }], openPrs: [] }).size).toBe(0);
  });

  it('marks the issues an open PR closes, even in another repo', () => {
    const set = deriveInProgress({
      local: [],
      openPrs: [
        { repo: 'a/b', number: 12, headRefName: 'fix-thing', closingRefs: ['a/b#5', 'c/d#9'] },
      ],
    });
    expect([...set].sort()).toEqual(['a/b#5', 'c/d#9']);
  });

  it("marks the issue an open PR's head branch names, in the PR's repo", () => {
    const set = deriveInProgress({
      local: [],
      openPrs: [{ repo: 'a/b', number: 12, headRefName: '7-slug', closingRefs: [] }],
    });
    expect([...set]).toEqual(['a/b#7']);
  });

  it('marks a PR itself when its head branch is checked out here', () => {
    const set = deriveInProgress({
      local: [{ repo: 'a/b', branches: ['fix-thing'] }],
      openPrs: [{ repo: 'a/b', number: 12, headRefName: 'fix-thing', closingRefs: [] }],
    });
    expect(set.has('a/b#12')).toBe(true);
  });

  it('does not cross repos on a bare branch number', () => {
    const set = deriveInProgress({ local: [{ repo: 'a/b', branches: ['3-x'] }], openPrs: [] });
    expect(set.has('c/d#3')).toBe(false);
  });
});

describe('branch parsing', () => {
  it('reads the issue number off the branch convention only', () => {
    expect(branchIssueNumber('9-soft-costs')).toBe(9);
    expect(branchIssueNumber('v9-thing')).toBeNull();
    expect(branchIssueNumber('123')).toBeNull();
    expect(branchIssueNumber(null)).toBeNull();
  });

  it('reads for-each-ref output', () => {
    expect(parseForEachRef('main\n79-repos\n\n')).toEqual(['main', '79-repos']);
  });

  it("reads each worktree's branch and skips a detached one", () => {
    const porcelain = [
      'worktree /code/oparna',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree /code/oparna-worktrees/72-tags',
      'HEAD def',
      'branch refs/heads/72-tags',
      '',
      'worktree /code/oparna-worktrees/scratch',
      'HEAD 123',
      'detached',
      '',
    ].join('\n');
    expect(parseWorktreeBranches(porcelain)).toEqual(['main', '72-tags']);
  });
});
