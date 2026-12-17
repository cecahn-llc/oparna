'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import {
  adoptExisting,
  realDeps,
  resolveAdd,
  startClone,
  type Resolution,
} from '@/lib/repos/add';
import { addFolder, removeFolder } from '@/lib/folders/store';
import { rescanRepos } from '@/lib/repos/discover';
import { setRepoVisibility } from '@/lib/repos/store';
import type { Visibility } from '@/lib/repos/visibility';

/**
 * Settings → Repos' verbs: choose a repo's visibility, scan again now, add a repo by URL, and keep
 * the list of folders Remote Start can start in (#85).
 *
 * The first two are local — hiding a repo is a statement about what oparna shows, not a change to
 * the repo. Add repo reads GitHub (never writes it) and clones onto this machine.
 */

const VISIBILITIES: readonly Visibility[] = ['auto', 'shown', 'hidden'];

/** `owner/name`, and nothing that merely looks like it. */
const REPO_SHAPE = /^[\w.-]+\/[\w.-]+$/;

/** Hide, Show, or hand it back to the automatic rule. Bound per row, so only the choice is posted. */
export async function chooseVisibility(repo: string, visibility: Visibility): Promise<void> {
  if (!REPO_SHAPE.test(repo) || !VISIBILITIES.includes(visibility)) return;
  await setRepoVisibility(repo, visibility);
  // Visibility decides what every list and the sidebar's repo filter show, not just this screen.
  revalidatePath('/', 'layout');
}

/**
 * Scan the disk now rather than waiting for the 10-minute timer — for the repo you cloned a minute
 * ago. The summary rides back in the query so the page can say what the scan found.
 */
export async function rescan(): Promise<void> {
  const s = await rescanRepos();
  revalidatePath('/', 'layout');
  const params = new URLSearchParams(
    s.error
      ? { problem: `Scan failed: ${s.error}` }
      : { scanned: String(s.found), added: String(s.added) },
  );
  redirect(`/repos?${params.toString()}`);
}

/* ─────────────────────────────  Add repo (#77)  ───────────────────────────── */

/** Where a resolution sends the person — every outcome is a state of the Repos screen. */
function addHref(res: Resolution, input: string): string {
  const p = new URLSearchParams();
  switch (res.kind) {
    case 'invalid':
    case 'unreachable':
      p.set('adding', '1');
      p.set('input', input);
      p.set('addProblem', res.error);
      break;
    case 'existing':
      p.set('existing', res.repo);
      p.set('at', res.path);
      break;
    case 'refused':
      p.set('adding', '1');
      p.set('repo', res.repo);
      p.set('folder', res.folder);
      p.set('addProblem', res.error);
      break;
    case 'clone':
      p.set('adding', '1');
      p.set('repo', res.repo);
      p.set('folder', res.folder);
      if (res.archived) p.set('archived', '1');
      if (res.defaultBranch) p.set('branch', res.defaultBranch);
      break;
  }
  return `/repos?${p.toString()}`;
}

/** An `existing` answer is acted on — recorded and shown — so Start a session finds the repo. */
async function settle(res: Resolution): Promise<Resolution> {
  if (res.kind !== 'existing') return res;
  const repo = await adoptExisting(res);
  revalidatePath('/', 'layout');
  return { ...res, repo };
}

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === 'string' ? v.slice(0, 500) : '';
}

/**
 * Step one: what was pasted, checked on GitHub and against the disk. Writes nothing — it answers
 * with the folder it would use, or with why it won't.
 */
export async function checkRepo(form: FormData): Promise<void> {
  const input = field(form, 'input');
  redirect(addHref(await settle(await resolveAdd(input, null, realDeps())), input));
}

/**
 * Step two: clone into the confirmed folder. Every check runs again — the folder was typed, and the
 * disk may have changed since step one — and only a clean plan starts the clone.
 */
export async function addRepo(form: FormData): Promise<void> {
  const repo = field(form, 'repo');
  const folder = field(form, 'folder');
  const res = await resolveAdd(repo, folder, realDeps());
  if (res.kind !== 'clone') redirect(addHref(await settle(res), repo));
  const job = startClone(res);
  redirect(`/repos?add=${job.id}`);
}

/* ─────────────────────────────  Folders (#85)  ───────────────────────────── */

/**
 * Add a folder to Remote Start's list. Every check is the validator's; the outcome rides back in the
 * query, with what was typed when it was refused so it can be corrected rather than retyped.
 */
export async function addFolderAction(form: FormData): Promise<void> {
  const input = field(form, 'path');
  const res = await addFolder(input);
  if (res.ok) revalidatePath('/', 'layout');
  const p = new URLSearchParams(
    res.ok ? { folderAdded: res.path } : { folderProblem: res.error, folderInput: input },
  );
  redirect(`/repos?${p.toString()}#folders`);
}

/** Bound per row with the stored path; removing one that's already gone is a no-op. */
export async function removeFolderAction(path: string): Promise<void> {
  if (typeof path !== 'string' || !path.startsWith('/')) return;
  await removeFolder(path);
  revalidatePath('/', 'layout');
  redirect('/repos#folders');
}
