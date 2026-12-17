import Link from 'next/link';

import { CircleCheck, Folder, Plus } from 'lucide-react';

import { ForgetParams } from '@/components/ForgetParams';
import { PlaneHeader } from '@/components/PlaneHeader';
import { SearchBox, SearchEmpty, SearchHit, SearchProvider } from '@/components/Search';
import { StartButton } from '@/components/StartButton';
import type { StartRow } from '@/lib/machine/remoteStart';
import { remoteStartView } from '@/lib/machine/remoteStartView';
import { lastRunLabel } from '@/lib/machine/sessions';
import { startSession } from './actions';

/**
 * Remote Start — a Claude Code Remote Control session in any repo on this machine, from the phone.
 *
 * Every visible repo from Settings → Repos whose checkout is here (#76), the one you started most
 * recently first and then by last commit, each with a Start button and a box to start it in a fresh
 * scratch worktree — plus the folders added on Settings → Repos (#85), which
 * start in place and so have no box. oparna launches the session itself. Starting is the third verb the
 * machine planes have, and like resume it lives on its own tab: Running observes and stops by
 * design (#42), and a start button there would quietly repeal that.
 *
 * **Read live on every request.** A start made a minute ago has to be at the top now.
 */
export const dynamic = 'force-dynamic';

type Params = {
  problem?: string;
  /** The repo a start just succeeded for — the banner's subject (#61). */
  started?: string;
  branch?: string;
  wt?: string;
};

type RawParams = Record<string, string | string[] | undefined>;

/** The banner's params — dropped from the address once shown, so a reload doesn't repeat it. */
const STARTED_PARAMS = ['started', 'branch', 'wt'];

/** Next hands back an array when a key repeats (`?started=a&started=b`); take the first, as the action wrote it. */
function readParams(raw: RawParams): Params {
  const one = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };
  return {
    problem: one('problem'),
    started: one('started'),
    branch: one('branch'),
    wt: one('wt'),
  };
}

function StartRowView({ row }: { row: StartRow }) {
  return (
    <div className="border-b border-border px-[16px] py-[12px]">
      <div className="flex items-baseline justify-between gap-[12px]">
        <span className="flex min-w-0 items-center gap-[7px]">
          <span className="truncate font-mono text-[14px] text-text">{row.name}</span>
          {row.kind === 'folder' ? (
            // Says what it is, so a folder can't be mistaken for a repo of the same name (#85).
            <span className="flex shrink-0 items-center gap-[3px] rounded-[4px] bg-surface px-[5px] py-[1px] text-[10px] font-medium text-text-dim">
              <Folder size={10} aria-hidden />
              folder
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-[11px] text-text-faint">
          {row.lastStart === null ? 'never' : lastRunLabel(row.lastStart)}
        </span>
      </div>

      <form
        action={startSession.bind(null, row.repo)}
        className="mt-[9px] flex flex-wrap items-center gap-x-[14px] gap-y-[6px]"
      >
        <StartButton />
        {/* A folder starts in place only — the action refuses the box for one anyway. */}
        {row.kind === 'folder' ? null : (
          <label className="flex cursor-pointer items-center gap-[6px] text-[12px] text-text-dim">
            <input type="checkbox" name="worktree" className="size-[15px] accent-accent" />
            in a worktree
          </label>
        )}
      </form>
    </div>
  );
}

export default async function RemoteStartPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  const raw = await searchParams;
  const params = readParams(raw);
  const q = Array.isArray(raw.q) ? raw.q[0] : raw.q;
  const view = await remoteStartView();
  const started = view.rows.filter((r) => r.lastStart !== null).length;
  const nFolders = view.rows.filter((r) => r.kind === 'folder').length;
  const nRepos = view.rows.length - nFolders;
  const counts = [
    `${nRepos} repo${nRepos === 1 ? '' : 's'}`,
    ...(nFolders > 0 ? [`${nFolders} folder${nFolders === 1 ? '' : 's'}`] : []),
  ].join(' · ');

  return (
    // Search (#73) matches the display name; the row key is `owner/name` or `folder:<path>`.
    <SearchProvider
      initial={q ?? null}
      rows={view.rows.map((r) => ({ id: r.repo, title: r.name }))}
    >
      <PlaneHeader
        title="Remote Start"
        subtitle={`${counts} · ${started} started remotely · newest first`}
        action={
          // A repo that isn't on the machine yet can't be started — Add repo (#77) gets it here.
          <Link
            href="/repos?adding=1"
            className="flex items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[6px] text-[12px] font-semibold text-accent"
          >
            <Plus size={13} aria-hidden />
            Add repo
          </Link>
        }
      >
        {view.rows.length > 0 ? (
          <div className="pb-[10px]">
            <SearchBox placeholder="Search repos" />
          </div>
        ) : null}
      </PlaneHeader>

      {/*
        What the last tap did, in the list's own flow (#61) — it replaced a "Session ready" sheet that
        had to be dismissed every time and whose Open-in-Claude link mostly didn't work. No link
        here: the session appears in the Claude app and under Running by itself. Every value came
        back out of the query string, so all of it renders as text.
      */}
      {params.started && !params.problem ? (
        <div className="flex items-start gap-[8px] border-b border-border bg-surface px-[16px] py-[11px]">
          <CircleCheck size={15} aria-hidden className="mt-[1px] shrink-0 text-st-active" />
          <p className="text-[12px] leading-[1.4] text-text-dim">
            <span className="font-semibold text-text">
              {params.wt === '1' ? 'Worktree and session up' : 'Session up'}
            </span>{' '}
            — <span className="font-mono text-text">{params.started}</span>
            {params.branch ? (
              <>
                {' '}
                on <span className="font-mono text-text">{params.branch}</span>
              </>
            ) : null}
            . It’s in the Claude app and under Machine › Running.
          </p>
          <ForgetParams keys={STARTED_PARAMS} />
        </div>
      ) : null}

      {params.problem ? (
        <div className="border-b border-border bg-warn-bg px-[16px] py-[10px]">
          <p className="text-[12px] leading-[1.35] text-warn-tx">{params.problem}</p>
        </div>
      ) : null}

      {view.errors.length > 0 ? (
        <div className="border-b border-border bg-warn-bg px-[16px] py-[10px]">
          {view.errors.map((e) => (
            <p key={e} className="text-[12px] leading-[1.35] text-warn-tx">
              {e}
            </p>
          ))}
        </div>
      ) : null}

      {view.rows.map((row) => (
        <SearchHit key={row.repo} id={row.repo}>
          <StartRowView row={row} />
        </SearchHit>
      ))}
      <SearchEmpty />
    </SearchProvider>
  );
}
