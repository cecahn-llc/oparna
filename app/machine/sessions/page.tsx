import Link from 'next/link';
import { CircleDot, ExternalLink, FolderX, GitBranch } from 'lucide-react';

import { RepoChipRow, selectedFirst } from '@/components/ListFilters';
import { PlaneHeader } from '@/components/PlaneHeader';
import {
  QueryLink,
  SearchAny,
  SearchBox,
  SearchEmpty,
  SearchHit,
  SearchProvider,
} from '@/components/Search';
import { ResumeButton } from '@/components/ResumeButton';
import {
  WINDOWS,
  lastRunLabel,
  resolveWindow,
  sessionsView,
  type StoredSession,
} from '@/lib/machine/sessions';
import { knownRepos } from '@/lib/machine/knownRepos';
import { sessionLink } from '@/lib/machine/remoteStart';
import {
  keepBands,
  machineChips,
  machineHref,
  selectedRepos,
  toggleRepo,
} from '@/lib/machine/repoFilter';
import { resumeSession } from './actions';

/**
 * The stored half of the machine plane — every Claude conversation on this disk, and a way back
 * into one.
 *
 * **Its case is the one where nothing is running.** When the machine loses power every tmux session
 * and every Claude session inside it dies at once; the transcripts all survive, and the terminal's
 * picker is the only thing that can find them, which is no use from a phone. The second case is
 * quieter and costs more: sessions get held open for a week because winding one down feels
 * irreversible. It is only irreversible while this screen does not exist.
 *
 * **Read live on every request, never mirrored** — the same stance as the running half, and for a
 * stronger reason: a session that started since the page rendered must not be offered as a resume,
 * because resuming a live session forks it instead of continuing it.
 */
export const dynamic = 'force-dynamic';

type Params = {
  since?: string;
  opened?: string;
  problem?: string;
  repo?: string | string[];
  q?: string;
};

function windowLabel(days: number | null): string {
  return days === null ? 'All time' : `${days} days`;
}

/** 1.2 MB. Roughly how big the conversation got, which is a real part of recognising it. */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SessionRow({
  session,
  since,
  /**
   * The group band already gave the reason, so the row must not repeat it.
   *
   * Every session under "Directory gone" is blocked for the same reason, and printing that sentence
   * under all 106 of them turns the one thing they have in common into the loudest thing on screen.
   * A varying reason — "running right now (pid …)" — still earns its line.
   */
  reasonInBand = false,
}: {
  session: StoredSession;
  since: string | null;
  reasonInBand?: boolean;
}) {
  const action = session.resumeBlockedBy ? (reasonInBand ? null : 'reason') : 'resume';

  return (
    <div className="border-b border-border px-[16px] py-[12px]">
      {/* Clamped: a fallback taken from a prompt can be a paragraph, and one row four lines tall
          buries the six around it. Two lines is enough to recognise a conversation by. */}
      <p className="line-clamp-2 text-[14px] leading-[1.35] text-text">{session.title}</p>

      <div className="mt-[5px] flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
        {session.branch ? (
          <span className="flex items-center gap-[4px] font-mono text-[11px] text-text-faint">
            <GitBranch size={11} aria-hidden className="shrink-0" />
            {session.branch}
          </span>
        ) : null}
        <span className="text-[11px] text-text-faint">{lastRunLabel(session.lastRun)}</span>
        <span className="text-[11px] text-text-faint">{sizeLabel(session.bytes)}</span>
        {session.running ? (
          <span className="flex items-center gap-[4px] text-[11px] text-st-active">
            <CircleDot size={11} aria-hidden className="shrink-0" />
            running now
          </span>
        ) : null}
        {/*
          The label says where the title came from when it is not the session's own. A row headed by
          the last thing you typed is useful; a row that lets you mistake that for a title Claude
          chose is how you scroll past the one you wanted.
        */}
        {session.titleSource !== 'title' ? (
          <span className="text-[11px] text-text-faint">from its {session.titleSource}</span>
        ) : null}
      </div>

      {action ? (
        <div className="mt-[9px] flex flex-wrap items-center gap-[8px]">
          {action === 'reason' ? (
            // Named, never hidden — the same stance as #42's reap guard. A control that is simply
            // absent is what sends you to the terminal to find out why.
            <span className="text-[11px] text-text-faint">
              Can’t pick up: {session.resumeBlockedBy}
            </span>
          ) : (
            <form action={resumeSession.bind(null, session.sessionId, since)}>
              <ResumeButton />
            </form>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default async function SessionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const windowDays = resolveWindow(params.since);
  const since = windowDays === null ? 'all' : String(windowDays);
  const [view, known] = await Promise.all([sessionsView(windowDays), knownRepos()]);
  const opened = sessionLink(params.opened);

  const selected = selectedRepos(params.repo);
  const q = params.q ?? null;
  const sinceParam = params.since ?? null;
  const chips = machineChips(
    view.repos.map((r) => ({ root: r.root, name: r.name, count: r.sessions.length })),
    known,
  );
  const bands = keepBands(view.repos, selected);
  // Stranded sessions have no repo left to belong to, so a repo filter leaves them out.
  const stranded = selected.size === 0 ? view.stranded : [];
  const shown = bands.reduce((n, r) => n + r.sessions.length, 0) + stranded.length;
  const href = (repos: Iterable<string>, since: string | null = sinceParam) =>
    machineHref('/machine/sessions', repos, { q, extra: { since } });

  const searchRow = (s: StoredSession, repo: string | null) => ({
    id: s.sessionId,
    title: `${s.title} ${s.branch ?? ''}`,
    repo,
  });
  const rows = [
    ...bands.flatMap((b) => b.sessions.map((s) => searchRow(s, b.name))),
    ...stranded.map((s) => searchRow(s, null)),
  ];

  return (
    <SearchProvider initial={q} rows={rows}>
      <PlaneHeader
        title="Stored Sessions"
        subtitle={`${shown} session${shown === 1 ? '' : 's'} of ${view.scanned} on disk · read live, never cached`}
      >
        <div className="flex w-full flex-col gap-[8px] pb-[10px]">
          <SearchBox placeholder="Search title, branch, repo" />
          <div className="flex w-full items-center gap-[7px] px-[16px]">
            {WINDOWS.map((days) => {
              const on = days === windowDays;
              return (
                <QueryLink
                  key={String(days)}
                  href={href(selected, days === null ? 'all' : String(days))}
                  className={
                    on
                      ? 'rounded-[14px] border border-transparent bg-accent px-[11px] py-[5px] text-[12px] font-semibold text-accent-fg'
                      : 'rounded-[14px] border border-border-strong bg-bg px-[11px] py-[5px] text-[12px] font-semibold text-text-dim'
                  }
                >
                  {windowLabel(days)}
                </QueryLink>
              );
            })}
          </div>
          <RepoChipRow
            allHref={href([])}
            chips={selectedFirst(chips, selected).map((c) => ({
              ...c,
              href: href(toggleRepo(selected, c.repo)),
              on: selected.has(c.repo),
            }))}
          />
        </div>
      </PlaneHeader>

      {/* What the last tap did. A resume takes seconds and ends somewhere else entirely, so the
          screen has to say where — a row that quietly changes to "running now" is not an answer. */}
      {opened ? (
        <div className="border-b border-border bg-surface px-[16px] py-[11px]">
          <p className="text-[12px] leading-[1.4] text-text-dim">
            Picked up. It is in the Claude app now, or open it directly:
          </p>
          <a
            href={opened}
            target="_blank"
            rel="noreferrer"
            className="mt-[4px] flex items-center gap-[4px] text-[13px] break-all text-accent"
          >
            {opened}
            <ExternalLink size={11} aria-hidden className="shrink-0" />
          </a>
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

      {shown === 0 ? (
        <div className="px-[16px] py-[28px]">
          <p className="text-[14px] leading-[1.4] text-text-dim">
            Nothing ran
            {selected.size > 0 ? ` in ${[...selected].join(', ')}` : ''}
            {windowDays === null ? '' : ` in the last ${windowLabel(windowDays)}`}.
            {selected.size > 0 ? (
              <>
                {' '}
                <Link href={href([])} className="text-accent">
                  Show every repo
                </Link>
                .
              </>
            ) : null}
          </p>
        </div>
      ) : null}

      {bands.map((repo) => (
        <SearchAny key={repo.root} ids={repo.sessions.map((s) => s.sessionId)}>
          <div className="flex items-center justify-between border-b border-border bg-surface px-[16px] py-[9px]">
            <span className="text-[11px] font-semibold tracking-[0.5px] text-text-dim uppercase">
              {repo.name}
            </span>
            <span className="text-[11px] text-text-faint">{repo.sessions.length}</span>
          </div>
          {repo.sessions.map((s) => (
            <SearchHit key={s.sessionId} id={s.sessionId}>
              <SessionRow session={s} since={since} />
            </SearchHit>
          ))}
        </SearchAny>
      ))}

      <SearchEmpty />

      {/*
        Kept apart rather than merely flagged. A quarter of the corpus is in this state and the
        share grows every time a worktree is reaped, so mixed in they would make the list read as a
        museum. Still listed: a conversation you can no longer resume is one you can still want to
        find.
      */}
      {stranded.length > 0 ? (
        <SearchAny ids={stranded.map((s) => s.sessionId)}>
          <div className="flex items-center justify-between border-b border-border bg-surface px-[16px] py-[9px]">
            <span className="flex items-center gap-[5px] text-[11px] font-semibold tracking-[0.5px] text-text-faint uppercase">
              <FolderX size={12} aria-hidden />
              Directory gone
            </span>
            <span className="text-[11px] text-text-faint">{stranded.length}</span>
          </div>
          {stranded.map((s) => (
            <SearchHit key={s.sessionId} id={s.sessionId}>
              <SessionRow session={s} since={since} reasonInBand />
            </SearchHit>
          ))}
          <p className="px-[16px] py-[12px] text-[11px] leading-[1.4] text-text-faint">
            These ran in worktrees that have since been removed. The conversation is still on disk
            and readable in a terminal; there is no directory left to reopen it in.
          </p>
        </SearchAny>
      ) : null}

      <p className="px-[16px] py-[14px] text-[11px] leading-[1.4] text-text-faint">
        {view.hidden > 0 ? (
          <>
            {view.hidden} older session{view.hidden === 1 ? '' : 's'} not shown —{' '}
            <Link href={href(selected, 'all')} className="text-accent">
              show everything
            </Link>
            .{' '}
          </>
        ) : null}
        {view.unnamed > 0
          ? `${view.unnamed} transcript${view.unnamed === 1 ? '' : 's'} had nothing to name ${
              view.unnamed === 1 ? 'it' : 'them'
            } by and ${view.unnamed === 1 ? 'is' : 'are'} left out.`
          : null}
      </p>
    </SearchProvider>
  );
}
