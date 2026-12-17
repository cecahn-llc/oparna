import { homedir } from 'node:os';

import { CircleCheck, Folder, FolderX, Plus, Trash2 } from 'lucide-react';

import { ForgetParams } from '@/components/ForgetParams';
import { SectionHeader } from '@/components/form/SectionHeader';
import { TextInput } from '@/components/form/TextInput';
import { pathKind } from '@/lib/folders/store';
import { tildify } from '@/lib/folders/validate';
import { samePath } from '@/lib/machine/remoteStart';
import type { FolderRow } from '@/db/schema';
import { addFolderAction, removeFolderAction } from './actions';

/**
 * Settings → Repos › Folders (#85) — directories Remote Start can start in that aren't GitHub repos.
 *
 * The one hand-kept list on a screen that is otherwise found, not configured: discovery has no
 * signal for which plain directories you'd want, so they're typed in. Each row says when it won't
 * appear on Remote Start and why — gone from disk, or already listed as a discovered repo.
 */

/** The add form's outcome — dropped from the address once shown. */
export const FOLDER_PARAMS = ['folderProblem', 'folderAdded', 'folderInput'];

const BUTTON =
  'flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[4px] text-[12px] font-medium';

function note(f: FolderRow, repoAt: (path: string) => string | null): { text: string; listed: boolean } {
  if (pathKind(f.path) !== 'dir') return { text: 'missing — not on Remote Start', listed: false };
  const repo = repoAt(f.path);
  if (repo) return { text: `already a repo: ${repo}`, listed: false };
  return { text: 'on Remote Start', listed: true };
}

export function Folders({
  folders,
  repos,
  problem,
  added,
  input,
}: {
  folders: FolderRow[];
  repos: { repo: string; path: string }[];
  problem?: string;
  added?: string;
  input?: string;
}) {
  const home = homedir();
  const repoAt = (path: string) => repos.find((r) => samePath(r.path, path))?.repo ?? null;

  return (
    <section id="folders" className="scroll-mt-[64px]">
      <SectionHeader>Folders · {folders.length}</SectionHeader>

      <form action={addFolderAction} className="border-b border-border px-[16px] py-[11px]">
        <p className="mb-[8px] text-[12px] leading-[1.4] text-text-dim">
          Folders that aren’t GitHub repos — a notes vault, a project with no remote. They show on
          Remote Start and start in place, without a worktree.
        </p>
        {problem ? (
          <p className="mb-[8px] rounded-[7px] bg-warn-bg px-[10px] py-[8px] text-[12px] leading-[1.35] text-warn-tx">
            {problem}
          </p>
        ) : null}
        {added && !problem ? (
          <p className="mb-[8px] flex items-center gap-[6px] text-[12px] text-text-dim">
            <CircleCheck size={13} aria-hidden className="text-st-active" />
            Added <span className="font-mono text-text">{tildify(added, home)}</span>
          </p>
        ) : null}
        {problem || added ? <ForgetParams keys={FOLDER_PARAMS} /> : null}
        <div className="flex items-center gap-[8px]">
          <TextInput
            name="path"
            aria-label="Folder path"
            placeholder="~/notes"
            defaultValue={problem ? input : undefined}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="font-mono text-[13px]"
          />
          <button
            type="submit"
            className="flex shrink-0 cursor-pointer items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[8px] text-[12px] font-semibold text-accent"
          >
            <Plus size={13} aria-hidden />
            Add folder
          </button>
        </div>
      </form>

      {folders.map((f) => {
        const n = note(f, repoAt);
        return (
          <div key={f.path} className="border-b border-border px-[16px] py-[11px]">
            <div className="flex items-center justify-between gap-[12px]">
              <span className="flex min-w-0 items-center gap-[7px]">
                {n.listed ? (
                  <Folder size={13} aria-hidden className="shrink-0 text-text-dim" />
                ) : (
                  <FolderX size={13} aria-hidden className="shrink-0 text-text-faint" />
                )}
                <span
                  className={`truncate font-mono text-[13px] ${n.listed ? 'text-text' : 'text-text-dim'}`}
                  title={f.path}
                >
                  {tildify(f.path, home)}
                </span>
              </span>
              <form action={removeFolderAction.bind(null, f.path)}>
                <button type="submit" className={`${BUTTON} text-text-dim`}>
                  <Trash2 size={11} aria-hidden />
                  Remove
                </button>
              </form>
            </div>
            <p className={`mt-[3px] text-[11px] ${n.listed ? 'text-text-faint' : 'text-warn-tx'}`}>{n.text}</p>
          </div>
        );
      })}
    </section>
  );
}
