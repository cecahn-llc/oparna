'use client';

import { Play } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/**
 * Pick this session back up.
 *
 * **The pending state is the entire reason this is a client island**, same as `RefreshButton`:
 * `useFormStatus` reads it off the enclosing form rather than holding state of its own, so the
 * page around it stays a server component. It earns the boundary here more than anywhere else in
 * the app — resuming answers a folder-trust dialog and waits for a banner, which takes seconds,
 * and a button that looks untouched for that long is a button you press twice.
 */
export function ResumeButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={
        pending
          ? 'flex items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[5px] text-[12px] font-medium text-text-faint'
          : 'flex cursor-pointer items-center gap-[5px] rounded-[6px] border border-border-strong px-[9px] py-[5px] text-[12px] font-medium text-accent'
      }
    >
      <Play size={11} aria-hidden />
      {pending ? 'Opening…' : 'Pick up'}
    </button>
  );
}
