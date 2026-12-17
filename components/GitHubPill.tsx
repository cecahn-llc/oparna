'use client';

/**
 * The issue number as a way straight out to GitHub (#53, from #52).
 *
 * It sits inside the row's own `<Link>` — at the end of the title, where the number always was — so
 * it cannot be an `<a>`: a link inside a link is invalid HTML and browsers split it apart. It is a
 * `role="link"` span that opens the issue itself and stops the tap from also opening the sheet.
 */
export function GitHubPill({ number, url }: { number: number; url: string }) {
  const open = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.open(url, '_blank', 'noreferrer');
  };

  return (
    <span
      role="link"
      tabIndex={0}
      aria-label={`Open #${number} on GitHub`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open(e);
      }}
      className="inline-flex translate-y-[-1px] items-center gap-[3px] rounded-full border border-border-strong px-[6px] py-[1px] align-middle font-mono text-[10px] whitespace-nowrap text-text-dim hover:border-text-faint hover:text-text"
    >
      <GitHubMark />#{number}
    </span>
  );
}

/** GitHub's mark. Inline because lucide dropped brand icons. */
function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" width={10} height={10} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
