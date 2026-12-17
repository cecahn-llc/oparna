/**
 * `owner/name` from a git remote URL, or null when the remote is not on GitHub.
 *
 * **The repo's name is what GitHub calls it, not what the folder is called.** Checkouts get renamed
 * and worktrees carry branch names, so the remote is the only thing on disk that agrees with the API
 * — which is why discovery keys every repo on this and never on a path.
 *
 * Pure, and deliberately not `server-only`, so the shapes below are asserted without a shell:
 *  - `git@github.com:owner/name.git` (scp-style ssh, with or without `.git`)
 *  - `ssh://git@github.com/owner/name` (url-style ssh, optionally with a port)
 *  - `https://github.com/owner/name(.git)(/)`, with or without credentials in the userinfo
 *
 * Anything else — GitLab, a local path, a GitHub URL with more than two segments — is null rather
 * than a guess. A wrong `owner/name` would be polled forever and fail forever; a null is simply a
 * checkout oparna does not track.
 */

/** GitHub's own rules, loosely: owners are `[A-Za-z0-9-]`, repo names add `.` and `_`. */
const SEGMENT = /^[A-Za-z0-9_.-]+$/;

export function parseGitHubRemote(url: string): string | null {
  const raw = url.trim();
  if (!raw) return null;

  let path: string | null = null;

  // scp-style: `user@github.com:owner/name` — no scheme, a colon before the path.
  const scp = /^(?:[^@/\s]+@)?github\.com:(.+)$/i.exec(raw);
  if (scp) {
    path = scp[1];
  } else {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol)) return null;
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    path = parsed.pathname;
  }

  const parts = path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/');
  if (parts.length !== 2) return null;

  const [owner, name] = parts;
  if (!SEGMENT.test(owner) || !SEGMENT.test(name) || name === '.' || name === '..') return null;
  return `${owner}/${name}`;
}
