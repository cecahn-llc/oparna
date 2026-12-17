export type SecondaryCtaProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children'> & {
  label: string;
  /** Optional trailing icon, 14×14 — an `external-link` or a `chevron-right`. Inherits `text-dim`. */
  icon?: React.ReactNode;
};

/**
 * The outlined action that sits beside or beneath a PrimaryCta — design.pen §3.6.
 *
 * `bg` fill on a `surface-sunken` sheet, so it recesses exactly like an input does. The icon
 * trails the label here (it leads on the primary), which is what keeps the two apart at a glance.
 */
export function SecondaryCta({ label, icon, className, ...props }: SecondaryCtaProps) {
  return (
    <button
      type="button"
      className={[
        'flex w-full items-center justify-center gap-[7px] rounded-[9px] border border-border-strong bg-bg py-[13px] text-[15px] font-semibold text-text',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {label}
      {icon ? (
        <span className="flex shrink-0 text-text-dim" aria-hidden>
          {icon}
        </span>
      ) : null}
    </button>
  );
}
