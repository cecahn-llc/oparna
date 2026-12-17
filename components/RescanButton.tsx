'use client';

import { RefreshCw } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/**
 * Scan the disk for repos now.
 *
 * A client island for the pending state only, like `StartButton`: a scan runs a few `git` calls per
 * checkout and takes a second or two, long enough that an untouched button gets pressed twice.
 */
export function RescanButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={
        pending
          ? 'flex shrink-0 items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[6px] text-[12px] font-semibold text-text-faint'
          : 'flex shrink-0 cursor-pointer items-center gap-[5px] rounded-[7px] bg-accent-soft px-[10px] py-[6px] text-[12px] font-semibold text-accent'
      }
    >
      <RefreshCw size={13} aria-hidden className={pending ? 'animate-spin' : undefined} />
      {pending ? 'Scanning…' : 'Rescan'}
    </button>
  );
}
