/**
 * Remote Start — the pure half: which repos are listed, in what order, what a start may target, and
 * where a worktree goes. No filesystem, database or subprocess here, so all of it is unit-tested;
 * `remoteStartView.ts` and the server action do the I/O around it, and `launch.ts` the launching.
 *
 * **The list is discovery's.** Every visible repo from Settings → Repos whose checkout is on this
 * machine, **plus the folders you added by hand (#85)** — directories that aren't GitHub repos (a
 * notes vault, a project with no remote). Folders start in place only: no worktree.
 *
 * The order comes from oparna's own start records (`remote_starts`).
 */

/** Latest start per row key (`owner/name`, or a folder key), as epoch ms. */
export type LastStarts = Map<string, number>;

/** A discovered GitHub repo, or a folder added by hand on Settings → Repos (#85). */
export type StartKind = 'repo' | 'folder';

export type StartRow = {
  /**
   * The row's identity, and the only thing the form sends back: `owner/name` for a repo,
   * `folder:<path>` for a folder (`folderKey`). It is also the key starts are recorded under.
   */
  repo: string;
  kind: StartKind;
  /** What the row shows: the short name, or `owner/name` when two repos share a short name. */
  name: string;
  /** The checkout. */
  path: string;
  /** Epoch ms of the last remote start, or null for never. */
  lastStart: number | null;
  /** Unix seconds of the last local commit, or null. */
  lastCommitAt: number | null;
};

export type StartCandidate = {
  /** The row key — see `StartRow.repo`. */
  repo: string;
  /** Defaults to `repo`. */
  kind?: StartKind;
  path: string;
  lastCommitAt: number | null;
};

/**
 * A folder's row key. `owner/name` never contains `:`, so this can't collide with a repo — and the
 * path inside it is re-resolved against the live list on every start, never trusted.
 */
export function folderKey(path: string): string {
  return `folder:${path}`;
}

/** The last path segment — `Writing` for `/Users/me/notes/Writing`. */
export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
}

/**
 * Folder display names: the folder's own name, unless another listed folder shares it — then both
 * show their `~`-relative path. A folder and a repo sharing a name is fine: the folder row is tagged.
 */
export function folderNames(paths: string[], home: string): Map<string, string> {
  const count = new Map<string, number>();
  for (const p of paths) count.set(baseName(p), (count.get(baseName(p)) ?? 0) + 1);
  const tilde = (p: string) => (p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
  return new Map(paths.map((p) => [p, (count.get(baseName(p)) ?? 0) > 1 ? tilde(p) : baseName(p)]));
}

/**
 * The folders Remote Start may list: those that exist and really are inside home, minus any whose
 * path is a discovered repo's checkout. That one shows as the repo — and only if the repo is
 * visible, so adding a folder never brings back a repo you hid.
 *
 * Both sides are compared by their real path (`real`, symlinks followed — #89), and the home check
 * is made again here: a row stored before #89 was saved as typed, so it may name a symlink, even one
 * that leads out of home.
 */
export function listableFolders(
  folders: string[],
  repoPaths: string[],
  deps: { isDir: (path: string) => boolean; home: string; real?: (path: string) => string | null },
): string[] {
  const real = (p: string) => deps.real?.(p) ?? p;
  const home = real(deps.home);
  const repos = repoPaths.map(real);
  return folders.filter((f) => {
    if (!deps.isDir(f)) return false;
    const r = real(f);
    if (!r.startsWith(`${home.replace(/\/+$/, '')}/`)) return false;
    return !repos.some((p) => samePath(p, r));
  });
}

/** The stem of a session's tmux name: the repo's short name, or the folder's own name. */
export function sessionBase(row: Pick<StartRow, 'kind' | 'repo' | 'path'>): string {
  return row.kind === 'folder' ? baseName(row.path) : shortName(row.repo);
}

/** The repo's short name — `oparna` for `cecahn-llc/oparna`. */
export function shortName(repo: string): string {
  return repo.slice(repo.indexOf('/') + 1);
}

/**
 * Display names: the short name, unless another listed repo shares it — then both show
 * `owner/name`, because "which `site`?" is not a question to answer with a Start button.
 */
export function displayNames(repos: string[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const r of repos) count.set(shortName(r), (count.get(shortName(r)) ?? 0) + 1);
  return new Map(repos.map((r) => [r, (count.get(shortName(r)) ?? 0) > 1 ? r : shortName(r)]));
}

/** A path compared as a path: no trailing slash. Discovery and the folder list both store absolute paths. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  return norm(a) === norm(b);
}

/**
 * One row per candidate — repos and folders together: most recently started first, then by last
 * local commit (a folder that isn't a git repo has none), then A→Z.
 *
 * Never-started rows go after every started one rather than being mixed in: the point of the order
 * is that the repo you were in yesterday is the first thing under your thumb. Among those, the repo
 * you last committed to is the next best guess.
 */
export function buildStartRows(
  candidates: StartCandidate[],
  starts: LastStarts,
  home = '',
): StartRow[] {
  const isFolder = (c: StartCandidate) => c.kind === 'folder';
  const names = displayNames(candidates.filter((c) => !isFolder(c)).map((c) => c.repo));
  const fnames = folderNames(candidates.filter(isFolder).map((c) => c.path), home);
  const rows: StartRow[] = candidates.map((c) => ({
    repo: c.repo,
    kind: c.kind ?? 'repo',
    name: (isFolder(c) ? fnames.get(c.path) : names.get(c.repo)) ?? c.repo,
    path: c.path,
    lastStart: starts.get(c.repo) ?? null,
    lastCommitAt: c.lastCommitAt,
  }));

  return rows.sort((a, b) => {
    if (a.lastStart !== null && b.lastStart !== null) return b.lastStart - a.lastStart;
    if (a.lastStart !== null) return -1;
    if (b.lastStart !== null) return 1;
    return (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0) || a.name.localeCompare(b.name);
  });
}

/**
 * The row a start may target, or null. **Only a listed row** — the form's value is the only thing
 * that reaches the launcher, and a crafted post naming a repo oparna did not discover (or one that
 * is hidden, or whose checkout is gone) must resolve to nothing rather than to a directory.
 */
export function findStartRow(rows: StartRow[], repo: unknown): StartRow | null {
  if (typeof repo !== 'string' || !repo) return null;
  return rows.find((r) => r.repo === repo) ?? null;
}

export type WorktreeHome = {
  /** The folder new worktrees go in. */
  parent: string;
  /** Files and folders to link back from the checkout, when present there and not tracked by git. */
  links: string[];
};

/**
 * What a new worktree links back to the checkout by default (#90): the untracked files a checkout
 * usually needs to run: env files and local tool config. Not `node_modules`: a linked one lets an
 * `npm install` in the worktree rewrite the checkout's, and Turbopack refuses a symlink out of the
 * project root. Add it through OPARNA_WORKTREE_LINKS if you want that trade. Only the ones that exist in the checkout and that git doesn't track are
 * linked, so nothing shadows a committed file.
 */
export const DEFAULT_WORKTREE_LINKS = ['.env', '.env.local', '.dev.vars', '.mcp.json', '.secrets'];

/**
 * The link list: `OPARNA_WORKTREE_LINKS` (comma-separated) when it is set — set but empty means link
 * nothing — otherwise the default. Only plain relative paths: `../x` or `/etc/x` is dropped, never
 * followed out of the checkout.
 */
export function worktreeLinks(env: string | undefined = process.env.OPARNA_WORKTREE_LINKS): string[] {
  const list = env === undefined ? DEFAULT_WORKTREE_LINKS : env.split(',').map((f) => f.trim()).filter(Boolean);
  return list.filter((f) => !f.startsWith('/') && !f.split('/').includes('..'));
}

/** Where a checkout's worktrees go: the `<checkout>-worktrees` sibling, and what they link back. */
export function resolveWorktreeHome(checkout: string, links: string[] = worktreeLinks()): WorktreeHome {
  return { parent: `${checkout.replace(/\/+$/, '')}-worktrees`, links };
}

/**
 * The session link, only if it is one.
 *
 * It comes back out of a query string, so a crafted address can put anything in it — including a
 * `javascript:` URL in an `<a href>` on a page whose origin can call every server action here.
 * Sign-in stops strangers, not a crafted link a signed-in browser follows; the value has exactly
 * one legitimate shape.
 */
export function sessionLink(url: string | null | undefined): string | null {
  return url && url.startsWith('https://claude.ai/') ? url : null;
}

