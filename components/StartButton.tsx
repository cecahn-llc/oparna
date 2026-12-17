'use client';

import { Rocket } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/**
 * Start a session in this project.
 *
 * A client island for the pending state only, the same as `ResumeButton`: a start answers a
 * folder-trust dialog, waits for a banner and sometimes cuts a worktree, which can take most of a
 * minute — and a button that looks untouched for that long is a button you press twice. The server
 * refuses the second press too; this is what keeps you from making it.
 */
export function StartButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={
        pending
          ? 'flex items-center gap-[5px] rounded-[6px] border border-border-strong px-[11px] py-[5px] text-[12px] font-medium text-text-faint'
          : 'flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[11px] py-[5px] text-[12px] font-medium text-accent'
      }
    >
      <Rocket size={11} aria-hidden />
      {pending ? 'Starting…' : 'Start'}
    </button>
  );
}
