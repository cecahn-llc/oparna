import { homedir } from 'node:os';

import Link from 'next/link';

import { CircleCheck, Eye, EyeOff, FolderGit2, Plus, RotateCcw } from 'lucide-react';

import { ForgetParams } from '@/components/ForgetParams';
import { RescanButton } from '@/components/RescanButton';
import { SidebarTrigger } from '@/components/Sidebar';
import { SectionHeader } from '@/components/form/SectionHeader';
import { listFolders } from '@/lib/folders/store';
import { lastRunLabel } from '@/lib/machine/sessions';
import { scanRoots } from '@/lib/repos/discover';
import { listRepos, type RepoListing } from '@/lib/repos/store';
import type { Visibility } from '@/lib/repos/visibility';
import { chooseVisibility, rescan } from './actions';
import { ADD_KEYS, AddRepo, isAdding, type AddParams } from './AddRepo';
import { Folders } from './Folders';

/**
 * Settings → Repos — every GitHub repo with a checkout on this machine.
 *
 * **Nothing here is set up; it is found.** The scan walks the scan roots at boot, every 10 minutes,
 * and on Rescan, so this screen is a readout with exactly one control per repo: whether it shows.
 * That replaced Connections, where a board and the repos feeding it had to be paired by hand before
 * anything appeared at all.
 *
 * Visible repos first, then hidden, each most recently touched first — the question this screen is
 * opened to answer is usually "why isn't X showing", and the hidden half is where the answer is.
 *
 * **Read live on every request.** A Hide tapped a moment ago, or a repo cloned a minute ago and
 * rescanned, has to be here now.
 */
export const dynamic = 'force-dynamic';

type RawParams = Record<string, string | string[] | undefined>;

/** The scan banner's params — dropped from the address once shown, so a reload doesn't repeat it. */
const SCAN_PARAMS = ['scanned', 'added', 'problem'];

function one(raw: RawParams, key: string): string | undefined {
  const v = raw[key];
  return Array.isArray(v) ? v[0] : v;
}

/** `/Users/me/code/x` → `~/code/x`. The home prefix is the same on every row and says nothing. */
function tildify(path: string, home = homedir()): string {
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * Why a repo is in the state it is, in a few words.
 *
 * An override is named as one, because "Hidden" alone reads as the rule's verdict and sends you
 * looking for a reason the rule never had.
 */
function stateNote(r: RepoListing): string {
  if (r.visibility === 'shown') return 'shown by you';
  if (r.visibility === 'hidden') return 'hidden by you';
  if (r.visible) return 'auto';
  return 'auto · quiet for 60 days';
}

const BUTTON =
  'flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[4px] text-[12px] font-medium';

function VisibilityButton({
  repo,
  to,
  children,
}: {
  repo: string;
  to: Visibility;
  children: React.ReactNode;
}) {
  return (
    <form action={chooseVisibility.bind(null, repo, to)}>
      <button type="submit" className={`${BUTTON} ${to === 'auto' ? 'text-text-dim' : 'text-accent'}`}>
        {children}
      </button>
    </form>
  );
}

function RepoRowView({ r }: { r: RepoListing }) {
  const slash = r.repo.indexOf('/');

  return (
    <div id={`repo-${r.repo}`} className="scroll-mt-[64px] border-b border-border px-[16px] py-[11px] target:bg-accent-soft">
      <div className="flex items-baseline justify-between gap-[12px]">
        <span className={`min-w-0 truncate font-mono text-[14px] ${r.visible ? 'text-text' : 'text-text-dim'}`}>
          <span className="text-text-faint">{r.repo.slice(0, slash + 1)}</span>
          {r.repo.slice(slash + 1)}
        </span>
        <span className="shrink-0 text-[11px] text-text-faint">
          {r.lastCommitAt === null ? 'no commits' : lastRunLabel(r.lastCommitAt * 1000)}
        </span>
      </div>

      <p className="mt-[2px] truncate font-mono text-[11px] text-text-faint" title={r.path}>
        {tildify(r.path)}
      </p>

      <div className="mt-[8px] flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px]">
        <span className="flex items-center gap-[5px] text-[12px] text-text-dim">
          {r.visible ? (
            <Eye size={13} aria-hidden className="text-st-active" />
          ) : (
            <EyeOff size={13} aria-hidden className="text-text-faint" />
          )}
          <span className={r.visible ? 'font-semibold text-text' : 'font-medium'}>
            {r.visible ? 'Visible' : 'Hidden'}
          </span>
          <span className="text-text-faint">· {stateNote(r)}</span>
        </span>

        <span className="flex items-center gap-[6px]">
          {r.visibility !== 'auto' ? (
            <VisibilityButton repo={r.repo} to="auto">
              <RotateCcw size={11} aria-hidden />
              Auto
            </VisibilityButton>
          ) : null}
          {r.visible ? (
            <VisibilityButton repo={r.repo} to="hidden">
              <EyeOff size={11} aria-hidden />
              Hide
            </VisibilityButton>
          ) : (
            <VisibilityButton repo={r.repo} to="shown">
              <Eye size={11} aria-hidden />
              Show
            </VisibilityButton>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * Nothing found. Says where it looked, because the fix is almost always the scan roots.
 */
function NothingFound({ roots }: { roots: string[] }) {
  return (
    <div className="flex flex-col items-center gap-[9px] px-[16px] py-[36px] text-center">
      <FolderGit2 size={22} aria-hidden className="text-text-faint" />
      <p className="text-[14px] leading-[1.35] font-normal text-text">No repos found yet.</p>
      <p className="max-w-[300px] text-[12px] leading-[1.4] font-normal text-text-faint">
        oparna looks for git checkouts with a GitHub remote under{' '}
        <span className="font-mono text-text-dim">{roots.join(', ')}</span>. Set{' '}
        <span className="font-mono text-text-dim">SCAN_ROOTS</span> in{' '}
        <span className="font-mono text-text-dim">.env</span> to look somewhere else.
      </p>
    </div>
  );
}

export default async function ReposPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const raw = await searchParams;
  const scanned = one(raw, 'scanned');
  const added = one(raw, 'added');
  const problem = one(raw, 'problem');
  const add = Object.fromEntries(ADD_KEYS.map((k) => [k, one(raw, k)])) as AddParams;

  const [rows, folders] = await Promise.all([listRepos(), listFolders()]);
  const roots = scanRoots().map((r) => tildify(r));
  const visible = rows.filter((r) => r.visible);
  const hidden = rows.filter((r) => !r.visible);

  return (
    <div className="flex w-full flex-col">
      <header className="sticky top-0 z-30 flex w-full items-center justify-between gap-[10px] border-b border-border bg-bg px-[16px] pt-[8px] pb-[9px]">
        <div className="flex min-w-0 items-center gap-[10px]">
          <SidebarTrigger />
          <div className="min-w-0">
            <h1 className="truncate text-[20px] font-bold tracking-[-0.2px] text-text">Repos</h1>
            <p className="mt-[2px] truncate text-[11px] text-text-faint">
              {rows.length} found under {roots.join(', ')} · {visible.length} visible
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-[6px]">
          {isAdding(add) ? null : (
            <Link
              href="/repos?adding=1"
              className="flex items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[6px] text-[12px] font-semibold text-accent"
            >
              <Plus size={13} aria-hidden />
              Add repo
            </Link>
          )}
          <form action={rescan}>
            <RescanButton />
          </form>
        </div>
      </header>

      <AddRepo p={add} />

      {scanned !== undefined && !problem ? (
        <div className="flex items-start gap-[8px] border-b border-border bg-surface px-[16px] py-[11px]">
          <CircleCheck size={15} aria-hidden className="mt-[1px] shrink-0 text-st-active" />
          <p className="text-[12px] leading-[1.4] text-text-dim">
            <span className="font-semibold text-text">Scanned</span> — {scanned} repo
            {scanned === '1' ? '' : 's'} on disk
            {added && added !== '0' ? `, ${added} new` : ', nothing new'}.
          </p>
          <ForgetParams keys={SCAN_PARAMS} />
        </div>
      ) : null}

      {problem ? (
        <div className="border-b border-border bg-warn-bg px-[16px] py-[10px]">
          <p className="text-[12px] leading-[1.35] text-warn-tx">{problem}</p>
          <ForgetParams keys={SCAN_PARAMS} />
        </div>
      ) : null}

      {rows.length === 0 ? (
        <NothingFound roots={roots} />
      ) : (
        <>
          {visible.length > 0 ? <SectionHeader>Visible · {visible.length}</SectionHeader> : null}
          {visible.map((r) => (
            <RepoRowView key={r.repo} r={r} />
          ))}
          {hidden.length > 0 ? <SectionHeader>Hidden · {hidden.length}</SectionHeader> : null}
          {hidden.map((r) => (
            <RepoRowView key={r.repo} r={r} />
          ))}
        </>
      )}

      <Folders
        folders={folders}
        repos={rows}
        problem={one(raw, 'folderProblem')}
        added={one(raw, 'folderAdded')}
        input={one(raw, 'folderInput')}
      />

      <SectionHeader>This browser</SectionHeader>
      <div className="flex items-center justify-between gap-[12px] px-[16px] py-[10px]">
        <p className="text-[12px] leading-[1.35] text-text-dim">
          Signed in with the token in .env. Changing the token signs out every device.
        </p>
        {/* A plain POST to a route handler — sign-out is gated, so only a signed-in browser reaches it. */}
        <form method="post" action="/api/signout">
          <button type="submit" className={`${BUTTON} text-text-dim`}>
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
