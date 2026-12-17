import {
  CircleDot,
  ExternalLink,
  GitBranch,
  Server,
  Trash2,
  Square,
  SquareTerminal,
} from 'lucide-react';

import Link from 'next/link';
import { headers } from 'next/headers';

import { CopyCommand } from '@/components/CopyCommand';
import { RepoChipRow, selectedFirst } from '@/components/ListFilters';
import { PlaneHeader } from '@/components/PlaneHeader';
import { SearchAny, SearchBox, SearchEmpty, SearchHit, SearchProvider } from '@/components/Search';
import { knownRepos } from '@/lib/machine/knownRepos';
import {
  keepBands,
  machineChips,
  machineHref,
  selectedRepos,
  toggleRepo,
} from '@/lib/machine/repoFilter';
import { attachCommand } from '@/lib/machine/tmuxCommand';
import { machineView, type Lane } from '@/lib/machine/lanes';
import { reapLane, stopLane, stopServer } from './actions';

/**
 * Frame 16/17, fused — what this machine is running, and how to stop it.
 *
 * **Read live on every request and never mirrored.** Machine state is true for seconds; a row in
 * SQLite would be stale before it rendered, and a stale list of what to kill is worse than a slow
 * one. That is the exact opposite of the board planes, deliberately.
 *
 * **The row is a LANE — a checkout — not a process, a port or a repo.** It is the one place a
 * session, a dev server, a branch and an issue meet. The two screens the design drew separately
 * (dev servers, sessions) are one screen here for that reason: they were always two views of the
 * same thing, and reading them apart is what made the machine illegible in the first place.
 */
export const dynamic = 'force-dynamic';

function Chip({ children, tone = 'dim' }: { children: React.ReactNode; tone?: 'dim' | 'warn' }) {
  const cls =
    tone === 'warn'
      ? 'border-warn-tx/40 bg-warn-bg text-warn-tx'
      : 'border-border-strong bg-bg text-text-dim';
  return (
    <span className={`rounded-[5px] border px-[6px] py-[2px] text-[11px] ${cls}`}>{children}</span>
  );
}

function LaneRow({ lane }: { lane: Lane }) {
  return (
    <div className="border-b border-border px-[16px] py-[12px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <GitBranch size={13} aria-hidden className="shrink-0 text-text-faint" />
        <span className="font-mono text-[13px] text-text">{lane.branch ?? '(detached)'}</span>
        {lane.issueNumber ? <Chip>#{lane.issueNumber}</Chip> : null}
        {lane.pr ? (
          <Chip>
            PR #{lane.pr.number} {lane.pr.state.toLowerCase()}
          </Chip>
        ) : null}
        {!lane.isWorktree && !lane.stranded ? <Chip>primary</Chip> : null}
        {lane.dirty ? <Chip tone="warn">uncommitted</Chip> : null}
        {lane.unpushed > 0 ? <Chip tone="warn">{lane.unpushed} unpushed</Chip> : null}
        {lane.stranded ? <Chip tone="warn">stranded — its directory is gone</Chip> : null}
      </div>

      {lane.sessions.length > 0 ? (
        <div className="mt-[8px] flex flex-col gap-[4px]">
          {lane.sessions.map((s) => (
            <div key={s.sessionId} className="flex flex-col gap-[3px]">
              <div className="flex items-center gap-[7px]">
                <CircleDot size={12} aria-hidden className="shrink-0 text-st-active" />
                <span className="text-[13px] text-text">{s.name || '(unnamed session)'}</span>
                <span className="text-[11px] text-text-faint">{s.status}</span>
              </div>
              {/*
                Which tmux session it lives in, and the command that gets you there (#62) — so
                finding the right terminal is a paste, not a `tmux ls` and a guess. Said plainly
                when there is no tmux session, rather than leaving a gap that reads as a failure.
              */}
              <div className="flex min-w-0 flex-wrap items-center gap-x-[7px] gap-y-[3px] pl-[19px]">
                {s.tmux ? (
                  <>
                    <span className="flex items-center gap-[4px] text-[11px] text-text-faint">
                      <SquareTerminal size={11} aria-hidden className="shrink-0" />
                      tmux <span className="font-mono text-text-dim">{s.tmux}</span>
                    </span>
                    <CopyCommand command={attachCommand(s.tmux)} />
                  </>
                ) : (
                  <span className="text-[11px] text-text-faint">not in tmux</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {lane.servers.length > 0 ? (
        <div className="mt-[8px] flex flex-col gap-[4px]">
          {lane.servers.map((server) => (
            <div key={server.pid} className="flex flex-wrap items-center gap-[7px]">
              <Server size={12} aria-hidden className="shrink-0 text-text-faint" />
              {/*
                Always DEV_BASE_URL, never localhost. The browser reading this runs on a different
                machine than the code, so a localhost link is dead on arrival — which is the whole
                difference between this being useful and being a read-only list.
              */}
              <a
                href={server.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-[4px] text-[13px] text-accent"
              >
                {server.command} :{server.port}
                <ExternalLink size={11} aria-hidden />
              </a>
              {server.ports.length > 1 ? (
                <span className="text-[11px] text-text-faint">
                  +{server.ports.length - 1} more port{server.ports.length > 2 ? 's' : ''}
                </span>
              ) : null}
              {server.isSelf ? (
                <span className="text-[11px] text-text-faint">this is oparna</span>
              ) : (
                <form action={stopServer.bind(null, lane.path, server.pid)}>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-[5px] border border-border-strong px-[7px] py-[2px] text-[11px] text-text-dim"
                  >
                    Stop
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
        {lane.stopBlockedBy ? (
          <span className="text-[11px] text-text-faint">Can’t stop: {lane.stopBlockedBy}</span>
        ) : (
          <form action={stopLane.bind(null, lane.path)}>
            <button
              type="submit"
              className="flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[5px] text-[12px] font-medium text-text-dim"
            >
              <Square size={11} aria-hidden />
              Stop lane
            </button>
          </form>
        )}

        {/*
          The refusal NAMES its reason rather than hiding the control. A greyed-out button that will
          not say why is exactly what sends you to the terminal to find out.
        */}
        {lane.reapBlockedBy ? (
          <span className="text-[11px] text-text-faint">Can’t reap: {lane.reapBlockedBy}</span>
        ) : (
          <form action={reapLane.bind(null, lane.path)}>
            <button
              type="submit"
              className="flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[5px] text-[12px] font-medium text-st-dropped"
            >
              <Trash2 size={11} aria-hidden />
              Reap worktree
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

type Params = { repo?: string | string[]; q?: string };

/** What search matches a lane on: its branch, issue, sessions' names, servers and repo. */
function laneTitle(lane: Lane): string {
  return [
    lane.branch ?? '',
    ...lane.sessions.map((s) => s.name ?? ''),
    ...lane.sessions.map((s) => s.tmux ?? ''),
    ...lane.servers.map((s) => `${s.command} ${s.port}`),
    lane.pr ? `PR ${lane.pr.number}` : '',
  ].join(' ');
}

export default async function MachinePage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const host = (await headers()).get('host');
  const [view, known] = await Promise.all([machineView(host), knownRepos()]);
  const laneCount = view.repos.reduce((n, r) => n + r.lanes.length, 0);

  const selected = selectedRepos(params.repo);
  const q = params.q ?? null;
  const chips = machineChips(
    view.repos.map((r) => ({
      root: r.root,
      name: r.name,
      count: r.lanes.length,
    })),
    known,
  );
  const bands = keepBands(view.repos, selected);
  // System processes belong to no repo, so a repo filter leaves them out.
  const system = selected.size === 0 ? view.system : [];

  const rows = [
    ...bands.flatMap((b) =>
      b.lanes.map((lane) => ({
        id: lane.path,
        title: laneTitle(lane),
        number: lane.issueNumber,
        repo: b.name,
      })),
    ),
    ...system.map((p) => ({
      id: `pid-${p.pid}`,
      title: `${p.command} ${p.ports.join(' ')}`,
    })),
  ];

  return (
    <SearchProvider initial={q} rows={rows}>
      <PlaneHeader
        title="Running"
        subtitle={`${laneCount} lane${laneCount === 1 ? '' : 's'} across ${view.repos.length} repo${
          view.repos.length === 1 ? '' : 's'
        } · read live, never cached`}
      >
        <div className="flex w-full flex-col gap-[8px] pb-[10px]">
          <SearchBox placeholder="Search branch, session, #issue, repo" />
          <RepoChipRow
            allHref={machineHref('/machine', [], { q })}
            chips={selectedFirst(chips, selected).map((c) => ({
              ...c,
              href: machineHref('/machine', toggleRepo(selected, c.repo), {
                q,
              }),
              on: selected.has(c.repo),
            }))}
          />
        </div>
      </PlaneHeader>

      {/* A source that could not be read is named. Rendering it as emptiness would say the machine
          is idle, which is the one answer this screen must never give wrongly. */}
      {view.errors.length > 0 ? (
        <div className="border-b border-border bg-warn-bg px-[16px] py-[10px]">
          {view.errors.map((e) => (
            <p key={e} className="text-[12px] leading-[1.35] text-warn-tx">
              {e}
            </p>
          ))}
        </div>
      ) : null}

      {view.repos.length === 0 ? (
        <div className="px-[16px] py-[28px]">
          <p className="text-[14px] leading-[1.4] text-text-dim">
            Nothing is running in a git repo right now.
          </p>
        </div>
      ) : bands.length === 0 ? (
        <div className="px-[16px] py-[28px]">
          <p className="text-[14px] leading-[1.4] text-text-dim">
            Nothing running in {[...selected].join(', ')}.{' '}
            <Link href={machineHref('/machine', [], { q })} className="text-accent">
              Show every repo
            </Link>
            .
          </p>
        </div>
      ) : (
        bands.map((repo) => (
          <SearchAny key={repo.root} ids={repo.lanes.map((l) => l.path)}>
            <div className="flex items-center justify-between border-b border-border bg-surface px-[16px] py-[9px]">
              <span className="text-[11px] font-semibold tracking-[0.5px] text-text-dim uppercase">
                {repo.name}
              </span>
              <span className="text-[11px] text-text-faint">{repo.lanes.length}</span>
            </div>
            {repo.lanes.map((lane) => (
              <SearchHit key={lane.path} id={lane.path}>
                <LaneRow lane={lane} />
              </SearchHit>
            ))}
          </SearchAny>
        ))
      )}

      <SearchEmpty />

      {/*
        Listed, never killable — no stop action at all rather than one that refuses. Roughly 40% of
        listeners on this machine are these, and a port you cannot account for is exactly what sends
        you hunting, so hiding them would make the screen less useful, not tidier.
      */}
      {system.length > 0 ? (
        <SearchAny ids={system.map((p) => `pid-${p.pid}`)}>
          <div className="flex items-center justify-between border-b border-border bg-surface px-[16px] py-[9px]">
            <span className="text-[11px] font-semibold tracking-[0.5px] text-text-faint uppercase">
              Not work
            </span>
            <span className="text-[11px] text-text-faint">{system.length}</span>
          </div>
          {system.map((p) => (
            <SearchHit key={p.pid} id={`pid-${p.pid}`}>
              <div className="flex items-center justify-between border-b border-border px-[16px] py-[9px]">
                <span className="text-[13px] text-text-dim">{p.command}</span>
                <span className="font-mono text-[11px] text-text-faint">
                  :{p.ports.slice(0, 3).join(' :')}
                </span>
              </div>
            </SearchHit>
          ))}
          <p className="px-[16px] py-[12px] text-[11px] text-text-faint">
            System processes — not in a git repo, so not yours to stop from here.
          </p>
        </SearchAny>
      ) : null}
    </SearchProvider>
  );
}
