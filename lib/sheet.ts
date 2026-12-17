import 'server-only';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { mirroredAvatars } from '@/lib/avatars';
import { initialsFor } from '@/lib/owner';
import { issueAssignees, issues } from '@/db/schema';
import type { Owner } from './design';
import { inProgressSet } from './inProgress';
import { itemRef, tagsFor, type TagKey } from './tags';

/**
 * Everything the issue sheet renders, for one item.
 *
 * Read from the mirror like everything else — opening a sheet must not cost a round trip, or the
 * survey stops being fluid the moment you look at something. Keyed on the **issue node id** (#71).
 */

export type SheetItem = {
  /** The issue's node id — the item's identity everywhere since #71. */
  itemId: string;
  issueNodeId: string;
  /** Short name, as the row draws it. */
  repo: string;
  number: number | null;
  title: string;
  url: string | null;
  /** The issue's open/closed state and reason — what the Actions menu and its glyph read (#54). */
  state: string | null;
  stateReason: string | null;
  kind: string;
  /** True only for an issue: the one kind the Actions menu can close or reopen. */
  closable: boolean;
  /**
   * Pre-rendered here rather than in the component.
   *
   * "How long ago" needs the clock, and reading the clock during render is impure — the same value
   * would drift between renders of the same tree.
   */
  updatedLabel: string | null;
  owner: Owner | null;
  /** All assignees, for the picker's current state — the row only ever shows the first. */
  assignees: { login: string; name: string | null }[];
  /** Labels as GitHub spells them — shown as they are; Later and Discuss are toggled from Actions. */
  labels: string[];
  /** In progress, Later, Discuss — what the Actions menu's toggles read (#72). */
  tags: TagKey[];
};

function ago(seconds: number): string {
  if (seconds < 60) return `${Math.max(seconds, 1)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export async function loadSheetItem(nodeId: string): Promise<SheetItem | null> {
  const [issue] = await db.select().from(issues).where(eq(issues.nodeId, nodeId)).limit(1);
  if (!issue) return null;

  const assignees = await db
    .select()
    .from(issueAssignees)
    .where(eq(issueAssignees.issueNodeId, nodeId));

  const owners = assignees
    .map((a) => ({ login: a.login, name: a.name }))
    .sort((a, b) => a.login.localeCompare(b.login));
  // The sheet draws the owner the same way the row does — #21's criterion is that the list, the
  // sheet and the picker agree — so it needs the same mirrored bytes.
  const avatar = await mirroredAvatars(owners.map((o) => o.login));
  const repo = issue.repo ?? 'unknown';
  const updatedAt = issue.updatedAt ?? null;

  let labels: string[] = [];
  try {
    const parsed = JSON.parse(issue.labels);
    if (Array.isArray(parsed)) labels = parsed.filter((l): l is string => typeof l === 'string');
  } catch {
    labels = [];
  }

  return {
    itemId: issue.nodeId,
    issueNodeId: issue.nodeId,
    repo: repo.includes('/') ? repo.split('/')[1] : repo,
    number: issue.number,
    title: issue.title,
    url: issue.url,
    state: issue.state,
    stateReason: issue.stateReason,
    kind: issue.kind,
    closable: issue.kind === 'Issue',
    updatedLabel:
      updatedAt === null
        ? null
        : `updated ${ago(Math.max(0, Math.floor(Date.now() / 1000) - updatedAt))} ago`,
    owner:
      owners.length > 0
        ? {
            login: owners[0].login,
            initials: initialsFor(owners[0].login, owners[0].name),
            avatar: avatar.get(owners[0].login) ?? null,
          }
        : null,
    assignees: owners,
    labels,
    tags: tagsFor(
      labels,
      issue.number !== null && (await inProgressSet()).has(itemRef(repo, issue.number)),
    ),
  };
}

/**
 * Who can be assigned.
 *
 * Deliberately **not** a repo-collaborator lookup: that is a live GitHub call to populate a picker
 * for a portfolio that is essentially single-user, and #10's rabbit-hole list says as much — don't
 * build a people-picker for a list of two. Everyone the mirror has ever seen assigned is the
 * candidate set, which on this portfolio is exactly right and costs nothing.
 */
export async function knownAssignees(): Promise<
  { login: string; name: string | null; avatar: string | null }[]
> {
  const rows = await db
    .selectDistinct({ login: issueAssignees.login, name: issueAssignees.name })
    .from(issueAssignees);

  const avatar = await mirroredAvatars(rows.map((r) => r.login));

  return rows
    .map((r) => ({ ...r, avatar: avatar.get(r.login) ?? null }))
    .sort((a, b) => a.login.localeCompare(b.login));
}
