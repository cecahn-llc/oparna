import { Check, Square, SquareCheck } from 'lucide-react';

export type OptionRowProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children'> & {
  label: string;
  /**
   * Leading glyph — a lucide icon at 14×14 (17×17 in the connect flow). Colour is inherited from
   * the row unless the icon sets its own, which is how family-coloured status glyphs keep their
   * colour while a plain glyph goes accent on selection.
   */
  glyph?: React.ReactNode;
  selected?: boolean;
  /** Multi-select rows carry a checkbox on the right instead of a check, and dim when unchecked. */
  multi?: boolean;
};

/**
 * A row inside a picker sheet — design.pen §3.6.
 *
 * Four states across two modes. Single-select puts the whole emphasis on the label (accent + 600)
 * and confirms with a check; multi-select leaves the label neutral and puts the state in the box,
 * because a list of five checked things should not be five lines of teal.
 */
export function OptionRow({
  label,
  glyph,
  selected = false,
  multi = false,
  className,
  ...props
}: OptionRowProps) {
  const labelClass = multi
    ? selected
      ? 'font-semibold text-text'
      : 'font-normal text-text-dim'
    : selected
      ? 'font-semibold text-accent'
      : 'font-normal text-text';

  return (
    <button
      type="button"
      aria-pressed={selected}
      className={[
        'flex w-full items-center justify-between gap-[10px] px-[16px] py-[11px] text-left',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      <span className="flex items-center gap-[9px]">
        {glyph ? (
          <span
            className={`flex shrink-0 ${!multi && selected ? 'text-accent' : 'text-text-dim'}`}
            aria-hidden
          >
            {glyph}
          </span>
        ) : null}
        <span className={`text-[15px] ${labelClass}`}>{label}</span>
      </span>

      {multi ? (
        selected ? (
          <SquareCheck size={18} aria-hidden className="shrink-0 text-accent" />
        ) : (
          <Square size={18} aria-hidden className="shrink-0 text-border-strong" />
        )
      ) : selected ? (
        <Check size={16} aria-hidden className="shrink-0 text-accent" />
      ) : null}
    </button>
  );
}
