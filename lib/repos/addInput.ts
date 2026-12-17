import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';

import { parseGitHubRemote } from './remote';

/**
 * The pure half of Add repo (#77): read what was pasted, pick a folder, and vet a folder.
 *
 * Not `server-only` and free of I/O, so every rule below is asserted without a shell, a database or
 * GitHub. The half that touches those is `add.ts`.
 */

/** GitHub's own rules, loosely — the same shape `parseGitHubRemote` accepts. */
const SEGMENT = /^[A-Za-z0-9_.-]+$/;

function pair(owner: string | undefined, name: string | undefined): string | null {
  if (!owner || !name) return null;
  const n = name.replace(/\.git$/i, '');
  if (!SEGMENT.test(owner) || !SEGMENT.test(n) || n === '.' || n === '..' || owner.startsWith('.')) {
    return null;
  }
  return `${owner}/${n}`;
}

/**
 * `owner/name` from whatever was pasted, or null when it is not a GitHub repo.
 *
 * Accepts what people actually copy: the address bar on any page of the repo
 * (`https://github.com/o/r/issues/3`, `/tree/main`, `?tab=…`), the same without a scheme, a clone
 * URL in either protocol, or bare `o/r`. Anything on another host is null — oparna mirrors GitHub
 * and nothing else, and a guess would clone the wrong thing.
 */
export function parseRepoInput(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;

  // Bare `owner/name` — no host, no scheme.
  const bare = /^([^/:@]+)\/([^/:@]+?)\/?$/.exec(raw);
  if (bare && !bare[1].includes('.')) return pair(bare[1], bare[2]);

  // Clone URLs (scp-style ssh, ssh://, exact https) are the remote parser's job.
  const remote = parseGitHubRemote(raw);
  if (remote) return remote;
  if (/^[^@/\s]+@/.test(raw) || /^(ssh|git):/i.test(raw)) return null;

  // A web address, with or without its scheme, possibly deep inside the repo.
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') return null;

  const [owner, name] = url.pathname.split('/').filter(Boolean);
  return pair(owner, name);
}

/** How deep below a scan root discovery looks — `discover.ts`'s `MAX_DEPTH`, which it must match. */
export const MAX_CHECKOUT_DEPTH = 3;

/** `~` and `~/x` against `home`; anything else as given. */
export function expandHome(path: string, home: string): string {
  if (path === '~') return home;
  if (path.startsWith('~/')) return join(home, path.slice(2));
  return path;
}

/** `root` itself, or somewhere inside it. */
function within(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Where a new clone of `owner`'s repo should go: the folder most of that owner's checkouts already
 * sit in, else the first scan root.
 *
 * `cecahn-llc` → `~/code/personal` because that is where its repos are, not because anything says
 * so. Only folders that would pass {@link validateFolder} count, so a stray clone outside the scan
 * roots can't make the suggestion something the form then refuses. Ties go to the folder that comes
 * first alphabetically, so the suggestion is stable between loads.
 */
export function suggestFolder(
  owner: string,
  known: { repo: string; path: string }[],
  roots: string[],
): string {
  const counts = new Map<string, number>();
  const o = owner.toLowerCase();
  for (const k of known) {
    if (k.repo.split('/')[0]?.toLowerCase() !== o) continue;
    const parent = dirname(k.path);
    if (validateFolder(parent, roots, '/nonexistent-home').error) continue;
    counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best?.[0] ?? roots[0];
}

export type FolderCheck = { folder: string; error: null } | { folder: null; error: string };

/**
 * Whether a typed folder may receive a clone, and the normalised folder if so.
 *
 * Absolute (after `~`), no `..` anywhere, inside a scan root, and shallow enough that the clone sits
 * within discovery's depth — a checkout the scan can't reach would never be refreshed and would
 * vanish from view the day its row is rebuilt. The issue's no-go: no arbitrary-path clones.
 */
export function validateFolder(input: string, roots: string[], home: string): FolderCheck {
  const raw = input.trim();
  if (!raw) return { folder: null, error: 'Choose a folder.' };
  if (raw.split(/[\\/]/).includes('..')) return { folder: null, error: 'The folder can’t contain “..”.' };

  const expanded = expandHome(raw, home);
  if (!isAbsolute(expanded)) return { folder: null, error: 'The folder must be an absolute path.' };
  const folder = normalize(expanded).replace(/(.)\/+$/, '$1');

  const root = roots.find((r) => within(r, folder));
  if (!root) {
    return { folder: null, error: `The folder must be inside ${roots.join(' or ')}.` };
  }
  // The clone lands one level below the folder.
  const depth = relative(root, folder).split(sep).filter(Boolean).length + 1;
  if (depth > MAX_CHECKOUT_DEPTH) {
    return {
      folder: null,
      error: `That’s too deep for the scan to find — keep it within ${MAX_CHECKOUT_DEPTH - 1} folders of ${root}.`,
    };
  }
  return { folder, error: null };
}
