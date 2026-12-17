'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { FolderGit2 } from 'lucide-react';

import { OptionRow } from '@/components/OptionRow';
import { Sheet } from '@/components/Sheet';
import { Field } from '@/components/form/Field';
import { Footnote } from '@/components/form/Footnote';
import { PrimaryCta } from '@/components/form/PrimaryCta';
import { Select } from '@/components/form/Select';
import { TextArea } from '@/components/form/TextArea';
import { TextInput } from '@/components/form/TextInput';
import { REPO_HUE_TEXT_CLASS } from '@/lib/design';
import type { CaptureResult, CaptureTarget } from '@/lib/capture';

/**
 * Frames 9 and 10 — capture, and its repo picker.
 *
 * **The one client island in the issues plane, and deliberately so.** Everything else is a server
 * component with URL state, because everything else is a single tap: pick a status, it writes, the
 * sheet closes. Capture is different in kind — it *accumulates* input across several controls
 * before anything is written, and routing each control through the URL would either lose the typed
 * title on every picker visit or push the whole draft into query params. A form holding form state
 * is the honest shape.
 *
 * The repo picker is a view within this same sheet rather than a separate sheet, for the same
 * reason: choosing a repo must not navigate away from a half-written issue. Since #71 the repo is
 * the only choice — no board, status or priority.
 */

export type CaptureSheetProps = {
  /** Visible repos, most recently active first. */
  targets: CaptureTarget[];
  onCapture: (input: { key: string; title: string; body: string }) => Promise<CaptureResult>;
  /**
   * Where the list is.
   *
   * This sheet closes by navigating rather than by a server redirect, so it is the one client-side
   * path that has to carry the position itself. Same requirement, different mechanism — and it went
   * to the bare route for exactly the same reason every action did.
   */
  returnTo: string;
};

type View = 'form' | 'repo';

export function CaptureSheet({ targets, onCapture, returnTo }: CaptureSheetProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [view, setView] = useState<View>('form');
  // No default, deliberately.
  //
  // This used to seed from the first target — one nobody chose, aimed at by every capture. That
  // would be a shrug if the target were cosmetic, but capture writes straight through to GitHub
  // with no confirmation step, so a default nobody picked is a real issue filed in a repo you don't
  // work in.
  //
  // Every cleverer default was considered and rejected in #23: remembering the last target trains
  // you to stop reading the control and fails silently; inferring one from the list behind the
  // sheet means dragging list context into an affordance that carries none. The answer is that
  // capture asks.
  const [target, setTarget] = useState<CaptureTarget | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [result, setResult] = useState<CaptureResult | null>(null);

  const close = () => router.replace(returnTo, { scroll: false });

  function submit() {
    if (!target || title.trim().length === 0) return;

    startTransition(async () => {
      const outcome = await onCapture({ key: target.key, title: title.trim(), body });
      // Only leave on success; a failure is said, not closed over.
      if (outcome.issue.ok) {
        router.replace(returnTo, { scroll: false });
        router.refresh();
        return;
      }
      setResult(outcome);
    });
  }

  if (result) {
    return (
      <Sheet title="Capture" onClose={close}>
        <CaptureReport result={result} onDone={close} />
      </Sheet>
    );
  }

  if (view === 'repo') {
    return (
      <Sheet title="Repo" onClose={() => setView('form')}>
        {targets.map((t) => (
          <OptionRow
            key={t.key}
            label={t.name}
            selected={t.key === target?.key}
            onClick={() => {
              setTarget(t);
              setView('form');
            }}
            glyph={<FolderGit2 size={17} className={REPO_HUE_TEXT_CLASS[t.hue]} />}
          />
        ))}
        <Footnote>
          The repos oparna shows, most recently active first. Hide or show them on Repos.
        </Footnote>
      </Sheet>
    );
  }

  return (
    <Sheet title="New issue" onClose={close}>
      <div className="flex w-full flex-col gap-[14px] px-[16px] pt-[12px]">
        {/*
          "Nothing chosen yet" and "nothing to choose" are kept apart: they look identical to a user
          and mean opposite things.
        */}
        <Field label="Repo" caption={target?.repo}>
          <Select
            icon={<FolderGit2 size={14} />}
            value={target?.name ?? (targets.length === 0 ? 'No repos to file into' : 'Choose a repo')}
            unset={!target}
            onClick={() => setView('repo')}
            disabled={targets.length === 0}
          />
        </Field>

        <Field label="Title" htmlFor="capture-title">
          <TextInput
            id="capture-title"
            placeholder="What needs doing?"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
        </Field>

        <Field label="Body" htmlFor="capture-body">
          <TextArea
            id="capture-body"
            placeholder="Optional"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
      </div>

      <div className="px-[16px] pt-[14px]">
        <PrimaryCta
          label={pending ? 'Creating…' : 'Create issue'}
          onClick={submit}
          disabled={pending || !target || title.trim().length === 0}
          className={pending || !target || title.trim().length === 0 ? 'opacity-50' : undefined}
        />
      </div>
    </Sheet>
  );
}

/** Rendered only when the issue was not created — says why, rather than closing over it. */
function CaptureReport({ result, onDone }: { result: CaptureResult; onDone: () => void }) {
  return (
    <div className="flex w-full flex-col gap-[12px] px-[16px] pt-[12px]">
      {result.issue.ok ? (
        <p className="text-[14px] leading-[1.4] text-text">
          Issue{' '}
          <a href={result.issue.url} target="_blank" rel="noreferrer" className="font-mono text-accent">
            #{result.issue.number}
          </a>{' '}
          was created.
        </p>
      ) : (
        <>
          <p className="text-[14px] leading-[1.4] text-text">The issue was not created.</p>
          <p className="text-[12px] leading-[1.4] text-text-faint">{result.issue.error}</p>
        </>
      )}

      <PrimaryCta label="Done" onClick={onDone} />
    </div>
  );
}
