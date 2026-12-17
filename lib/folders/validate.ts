import { isAbsolute, resolve, sep } from 'node:path';

/**
 * Whether a typed path may become a Remote Start folder (#85) — pure, so every refusal is tested.
 *
 * The rules, each with the sentence the form shows:
 * - absolute, or `~/…` (expanded against home) — a relative path has no fixed meaning on a server
 * - inside your home folder — a session can be started in whatever is on this list, so the list
 *   stays within the account's own files
 * - exists, and is a directory
 * - not already on the list
 *
 * The path is normalised with `resolve` (no trailing slash, no `..`) and then through `realpath`
 * (#89): "inside your home folder" has to be about where a folder really is, not how it was typed.
 * A symlink at `~/escape` pointing at `/` would otherwise make the whole disk a start target, so the
 * real path is what gets checked, stored and shown.
 */

export type FolderDeps = {
  home: string;
  /** `'dir'`, `'file'` (anything not a directory), or null when nothing is there. */
  kind: (path: string) => 'dir' | 'file' | null;
  /** Paths already on the list, as stored. */
  existing: string[];
  /** Where a path really is, symlinks followed; null when nothing is there. Defaults to no resolving. */
  realpath?: (path: string) => string | null;
};

export type FolderCheck = { ok: true; path: string } | { ok: false; error: string };

/** `/Users/me/x` → `~/x`, for messages. */
export function tildify(path: string, home: string): string {
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function checkFolder(input: unknown, deps: FolderDeps): FolderCheck {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return { ok: false, error: 'Type the folder’s path.' };

  const expanded = raw === '~' ? deps.home : raw.startsWith('~/') ? `${deps.home}${raw.slice(1)}` : raw;
  if (!isAbsolute(expanded)) {
    return { ok: false, error: `${raw} isn’t a full path — start it with / or ~/.` };
  }

  const real = (p: string) => deps.realpath?.(p) ?? p;
  const path = real(resolve(expanded));
  const home = real(resolve(deps.home));
  if (path === home) return { ok: false, error: 'Pick a folder inside your home folder, not home itself.' };
  if (!path.startsWith(`${home}${sep}`)) {
    return { ok: false, error: `${path} is outside your home folder — only folders under ~ can be added.` };
  }

  const shown = tildify(path, home);
  const kind = deps.kind(path);
  if (kind === null) return { ok: false, error: `${shown} doesn’t exist.` };
  if (kind !== 'dir') return { ok: false, error: `${shown} is a file, not a folder.` };
  if (deps.existing.includes(path)) return { ok: false, error: `${shown} is already on the list.` };

  return { ok: true, path };
}
