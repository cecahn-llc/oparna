import { ChevronDown } from 'lucide-react';

export type SelectProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children' | 'value'> & {
  /** Leading glyph, 14×14. Inherits `text-dim` unless the icon sets its own colour. */
  icon?: React.ReactNode;
  /** The current value. A node, not a string, because a Select can hold a chip instead of text. */
  value: React.ReactNode;
  /** A Select holding a chip loses 1px of vertical padding so the chip does not grow the control. */
  chip?: boolean;
  /**
   * Nothing has been chosen yet.
   *
   * The value reads as a prompt rather than an answer — faint, like the label above it — so an
   * unset control is legible as unset at a glance instead of looking like a repo actually named
   * "Choose a repo". Capture's repo control is the only one with this state, and it has it because
   * #23 made choosing the target deliberate rather than a default nobody picked.
   */
  unset?: boolean;
};

/**
 * A select inside a sheet — design.pen §3.6.
 *
 * A button, not a native `<select>`: every one of these opens a picker sheet, because the picker is
 * where the option rows get their glyphs, colours and footnotes.
 */
export function Select({ icon, value, chip = false, unset = false, className, ...props }: SelectProps) {
  return (
    <button
      type="button"
      className={[
        'flex w-full items-center justify-between rounded-[8px] border border-border-strong bg-bg px-[12px]',
        chip ? 'py-[9px]' : 'py-[10px]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      <span className="flex items-center gap-[7px]">
        {icon ? (
          <span
            className={`flex shrink-0 ${unset ? 'text-text-faint' : 'text-text-dim'}`}
            aria-hidden
          >
            {icon}
          </span>
        ) : null}
        <span className={`text-[14px] font-medium ${unset ? 'text-text-faint' : 'text-text'}`}>
          {value}
        </span>
      </span>
      <ChevronDown size={14} aria-hidden className="shrink-0 text-text-dim" />
    </button>
  );
}
