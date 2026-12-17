'use client';

/**
 * The error boundary the app did not have.
 *
 * There was none anywhere under `app/`, while every list route does uncaught async work at the top —
 * building the list, reading freshness. A corrupt row, a locked WAL or a schema
 * mismatch therefore rendered Next's default error page, and the README claimed the opposite:
 * "a missing scope shows as a named failure, never as an empty list." That was true for credential
 * problems, which have their own banner, and for nothing else.
 *
 * Deliberately says what broke AND that the data is safe, because the honest worry when a local
 * cockpit breaks is whether it took anything with it. It did not: GitHub is the system of record and
 * the mirror is a cache, so the worst case is a re-poll.
 */
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-start gap-[14px] px-[16px] py-[32px]">
      <h1 className="text-[20px] font-bold tracking-[-0.2px] text-text">Something went wrong</h1>
      <p className="max-w-[46ch] text-[14px] leading-[1.45] text-text-dim">
        This screen could not be built. Nothing has been lost — GitHub holds the real data and the
        local copy is a cache, so the worst case is one poll.
      </p>
      <pre className="max-w-full overflow-x-auto rounded-[7px] border border-border-strong bg-surface px-[11px] py-[9px] font-mono text-[12px] text-text-dim">
        {error.message || 'no message'}
      </pre>
      <button
        type="button"
        onClick={reset}
        className="cursor-pointer rounded-[7px] bg-accent px-[13px] py-[8px] text-[14px] font-semibold text-accent-fg"
      >
        Try again
      </button>
    </div>
  );
}
