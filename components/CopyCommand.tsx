'use client';

import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * A shell command with a copy button (#62).
 *
 * **oparna is reached over plain http on the tailnet**, and browsers only give the async clipboard
 * API to secure contexts — so `navigator.clipboard` is simply absent on exactly the device this is
 * for. The fallback is the old `execCommand('copy')` on a hidden textarea, which still works there.
 * If that fails too, the command is selected on screen and the button says so: a copy button that
 * silently does nothing is worse than none.
 */
export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'selected'>('idle');
  const codeRef = useRef<HTMLElement>(null);
  // One reset at a time: a second tap restarts the clock rather than being cut short by the first's.
  const resetRef = useRef<number | undefined>(undefined);

  const copy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(command);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = legacyCopy(command);

    if (!ok && codeRef.current) {
      const range = document.createRange();
      range.selectNodeContents(codeRef.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }

    setState(ok ? 'copied' : 'selected');
    window.clearTimeout(resetRef.current);
    resetRef.current = window.setTimeout(() => setState('idle'), 2000);
  };

  return (
    <span className="flex min-w-0 items-center gap-[6px]">
      <code
        ref={codeRef}
        className="min-w-0 truncate rounded-[5px] border border-border bg-surface px-[6px] py-[2px] font-mono text-[11px] text-text-dim select-all"
      >
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy: ${command}`}
        className="flex shrink-0 cursor-pointer items-center gap-[4px] rounded-[5px] border border-border-strong px-[6px] py-[2px] text-[11px] text-text-dim"
      >
        {state === 'copied' ? (
          <Check size={11} aria-hidden className="text-st-active" />
        ) : (
          <Copy size={11} aria-hidden />
        )}
        {state === 'copied' ? 'Copied' : state === 'selected' ? 'Selected — copy it' : 'Copy'}
      </button>
    </span>
  );
}

/**
 * `execCommand('copy')` on an off-screen textarea — the copy path that still exists over http.
 *
 * Written for iOS Safari, the browser this matters most on: there `select()` on a readonly field
 * selects nothing, so the field is left editable and selected with `setSelectionRange`, at 16px so
 * the focus does not zoom the page. Focus goes back where it was afterwards, so a keyboard or
 * VoiceOver user is not dropped onto the page body. And it only reports success when the whole command was actually
 * selected, because `execCommand` can return true having copied nothing — "Copied" over an empty
 * clipboard is the silent failure this component exists to avoid.
 */
function legacyCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  area.style.fontSize = '16px';
  const returnFocus = document.activeElement as HTMLElement | null;
  document.body.appendChild(area);
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const selected = area.selectionEnd - area.selectionStart === text.length;
    return selected && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
    returnFocus?.focus();
  }
}
