import Link from 'next/link';

/**
 * Repos the poll has never once been able to read — deleted, forbidden, a remote naming nothing.
 *
 * Deliberately not the failed-poll strip (#79 review): the lists are not stale because of them, they
 * simply have nothing from those repos, and a permanent amber band would teach you to ignore the
 * band. One quiet line, pointing at where such a repo is hidden.
 */
export function UnreadableRepos({ repos }: { repos: string[] }) {
  if (repos.length === 0) return null;
  const shown = repos.slice(0, 3).join(', ');
  const more = repos.length > 3 ? ` and ${repos.length - 3} more` : '';
  return (
    <p className="border-b border-border px-[16px] py-[8px] text-[12px] leading-[1.35] text-text-dim">
      Can’t read {repos.length === 1 ? 'one repo' : `${repos.length} repos`} on GitHub: {shown}
      {more}.{' '}
      <Link href="/repos" className="text-accent">
        Hide on Repos
      </Link>
    </p>
  );
}
