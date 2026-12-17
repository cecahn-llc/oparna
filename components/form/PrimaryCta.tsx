export type PrimaryCtaProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children'> & {
  label: string;
  /** Optional leading icon, 15×15. Inherits `accent-fg`. */
  icon?: React.ReactNode;
};

/**
 * The one filled action on a sheet — design.pen §3.6.
 *
 * This is the fifth and last job teal does. A screen gets exactly one of these; a second filled
 * button would make neither of them mean "the thing you came here to do".
 */
export function PrimaryCta({ label, icon, className, ...props }: PrimaryCtaProps) {
  return (
    <button
      type="button"
      className={[
        'flex w-full items-center justify-center gap-[7px] rounded-[9px] bg-accent py-[13px] text-[15px] font-semibold text-accent-fg',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {icon ? (
        <span className="flex shrink-0" aria-hidden>
          {icon}
        </span>
      ) : null}
      {label}
    </button>
  );
}
