import { homedir } from 'node:os';
import Link from 'next/link';

import { CircleCheck, Circle, Download, LoaderCircle, Search, X } from 'lucide-react';

import { RefreshWhile } from '@/components/RefreshWhile';
import { Field } from '@/components/form/Field';
import { SubmitCta } from '@/components/form/SubmitCta';
import { TextInput } from '@/components/form/TextInput';
import { getAddJob, type AddPhase } from '@/lib/repos/add';
import { addRepo, checkRepo } from './actions';

/**
 * Add repo (#77), inline at the top of Settings → Repos — paste, confirm the folder, watch it land.
 *
 * Every step is a state of the URL, so it survives a reload and Back walks it in reverse:
 * `?adding=1` (paste), `?adding=1&repo=…&folder=…` (confirm), `?add=<job>` (progress) and
 * `?existing=…&at=…` (already here). A panel rather than a sheet because each step is a server
 * round-trip — there is no client state to keep in a sheet.
 */

export type AddParams = {
  adding?: string;
  input?: string;
  repo?: string;
  folder?: string;
  archived?: string;
  branch?: string;
  addProblem?: string;
  existing?: string;
  at?: string;
  add?: string;
};

export const ADD_KEYS: (keyof AddParams)[] = [
  'adding',
  'input',
  'repo',
  'folder',
  'archived',
  'branch',
  'addProblem',
  'existing',
  'at',
  'add',
];

export function isAdding(p: AddParams): boolean {
  return Boolean(p.adding || p.existing || p.add);
}

function tildify(path: string, home = homedir()): string {
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

const name = (repo: string) => repo.slice(repo.indexOf('/') + 1);
const startHref = (repo: string) => `/machine/start?q=${encodeURIComponent(name(repo))}`;
const issuesHref = (repo: string) => `/issues?repo=${encodeURIComponent(repo)}`;

const LINK =
  'flex items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[6px] text-[12px] font-semibold text-accent';

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border bg-surface-sunken px-[16px] pt-[12px] pb-[16px]">
      <div className="mb-[10px] flex items-center justify-between">
        <h2 className="text-[14px] font-semibold text-text">{title}</h2>
        <Link href="/repos" aria-label="Close" className="p-[4px] text-text-faint">
          <X size={16} aria-hidden />
        </Link>
      </div>
      {children}
    </section>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p className="mb-[10px] rounded-[7px] bg-warn-bg px-[10px] py-[8px] text-[12px] leading-[1.35] text-warn-tx">
      {text}
    </p>
  );
}

function RepoName({ repo }: { repo: string }) {
  const slash = repo.indexOf('/');
  return (
    <span className="font-mono text-text">
      <span className="text-text-faint">{repo.slice(0, slash + 1)}</span>
      {repo.slice(slash + 1)}
    </span>
  );
}

const STEPS: { phase: AddPhase; label: string }[] = [
  { phase: 'cloning', label: 'Cloning' },
  { phase: 'syncing', label: 'Syncing issues and PRs' },
  { phase: 'ready', label: 'Ready' },
];
const ORDER: AddPhase[] = ['checking', 'cloning', 'syncing', 'ready'];

function Progress({ id }: { id: string }) {
  const job = getAddJob(id);
  if (!job) {
    return (
      <Panel title="Add repo">
        <p className="text-[12px] text-text-dim">
          That add is no longer tracked — the server restarted, or it finished a while ago. If it
          cloned, the repo is in the list below.
        </p>
      </Panel>
    );
  }

  const done = job.phase === 'ready' || job.phase === 'failed';
  const at = ORDER.indexOf(job.phase);

  return (
    <Panel title="Adding">
      <RefreshWhile active={!done} />
      <p className="mb-[10px] text-[13px]">
        <RepoName repo={job.repo} />
        <span className="block truncate font-mono text-[11px] text-text-faint">{tildify(job.target)}</span>
      </p>

      {job.phase === 'failed' ? (
        <Problem text={job.error ?? 'The add failed.'} />
      ) : (
        <ol className="mb-[12px] flex flex-col gap-[7px]">
          {STEPS.map((s) => {
            const i = ORDER.indexOf(s.phase);
            const state = job.phase === 'ready' || i < at ? 'done' : i === at ? 'now' : 'later';
            return (
              <li key={s.phase} className="flex items-center gap-[8px] text-[13px]">
                {state === 'done' ? (
                  <CircleCheck size={15} aria-hidden className="text-st-active" />
                ) : state === 'now' ? (
                  <LoaderCircle size={15} aria-hidden className="animate-spin text-accent" />
                ) : (
                  <Circle size={15} aria-hidden className="text-text-faint" />
                )}
                <span className={state === 'later' ? 'text-text-faint' : 'text-text'}>{s.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      {job.phase === 'ready' ? (
        <>
          {job.syncError ? <Problem text={`Cloned, but the first sync failed: ${job.syncError}`} /> : null}
          <div className="flex flex-wrap gap-[8px]">
            <Link href={startHref(job.repo)} className={LINK}>
              Start a session
            </Link>
            <Link href={issuesHref(job.repo)} className={LINK}>
              Its issues
            </Link>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

function Existing({ repo, at }: { repo: string; at?: string }) {
  return (
    <Panel title="Already on this machine">
      <p className="mb-[12px] text-[13px] leading-[1.4] text-text-dim">
        <RepoName repo={repo} /> is already checked out
        {at ? (
          <>
            {' '}
            at <span className="font-mono text-text">{tildify(at)}</span>
          </>
        ) : null}
        . Nothing was cloned, and it’s set to Show.
      </p>
      <div className="flex flex-wrap gap-[8px]">
        <Link href={startHref(repo)} className={LINK}>
          Start a session
        </Link>
        <Link href={`/repos#repo-${repo}`} className={LINK}>
          Its row here
        </Link>
      </div>
    </Panel>
  );
}

function Paste({ input, problem }: { input?: string; problem?: string }) {
  return (
    <Panel title="Add repo">
      {problem ? <Problem text={problem} /> : null}
      <form action={checkRepo} className="flex flex-col gap-[12px]">
        <Field
          label="GitHub repo"
          htmlFor="add-input"
          caption="A github.com URL — any page of the repo — or owner/name."
        >
          <TextInput
            id="add-input"
            name="input"
            defaultValue={input}
            placeholder="https://github.com/owner/name"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            required
          />
        </Field>
        <SubmitCta label="Check" pendingLabel="Checking GitHub…" icon={<Search size={15} />} />
      </form>
    </Panel>
  );
}

function Confirm(p: { repo: string; folder?: string; archived?: string; branch?: string; problem?: string }) {
  return (
    <Panel title="Add repo">
      {p.problem ? <Problem text={p.problem} /> : null}
      <p className="mb-[12px] text-[13px] leading-[1.4] text-text-dim">
        <CircleCheck size={13} aria-hidden className="mr-[5px] inline text-st-active" />
        <RepoName repo={p.repo} />
        {p.branch ? <> · {p.branch}</> : null}
        {p.archived ? <span className="text-warn-tx"> · archived</span> : null}
      </p>
      <form action={addRepo} className="flex flex-col gap-[12px]">
        <input type="hidden" name="repo" value={p.repo} />
        <Field
          label="Clone into"
          htmlFor="add-folder"
          caption={`It lands in ${p.folder ? tildify(p.folder) : '…'}/${name(p.repo)}. Suggested from where this owner’s other repos are, else the first scan root.`}
        >
          <TextInput
            id="add-folder"
            name="folder"
            defaultValue={p.folder ? tildify(p.folder) : ''}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            required
            className="font-mono"
          />
        </Field>
        <SubmitCta label="Add" pendingLabel="Starting clone…" icon={<Download size={15} />} />
      </form>
      <Link href="/repos?adding=1" className="mt-[10px] block text-center text-[12px] text-text-faint">
        A different repo
      </Link>
    </Panel>
  );
}

export function AddRepo({ p }: { p: AddParams }) {
  if (p.add) return <Progress id={p.add} />;
  if (p.existing) return <Existing repo={p.existing} at={p.at} />;
  if (p.repo) {
    return (
      <Confirm
        repo={p.repo}
        folder={p.folder}
        archived={p.archived}
        branch={p.branch}
        problem={p.addProblem}
      />
    );
  }
  if (p.adding) return <Paste input={p.input} problem={p.addProblem} />;
  return null;
}
