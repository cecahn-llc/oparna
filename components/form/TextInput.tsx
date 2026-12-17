export type TextInputProps = React.ComponentPropsWithoutRef<'input'>;

/**
 * A text input inside a sheet — design.pen §3.6.
 *
 * The recessed look is elevation inversion, not an inner shadow: the sheet is `surface-sunken` and
 * the input is `bg`, i.e. darker than the thing containing it.
 */
export function TextInput({ className, ...props }: TextInputProps) {
  // The design gives a filled input the same accent border as a focused one. `:placeholder-shown`
  // buys that with no state, but only for an input that actually has a placeholder to show.
  const filled = props.placeholder ? '[&:not(:placeholder-shown)]:border-accent' : '';

  return (
    <input
      className={[
        'w-full rounded-[8px] border border-border-strong bg-bg px-[12px] py-[10px] text-[14px] leading-[1.35] font-normal text-text placeholder:text-text-faint focus:border-accent focus:outline-none',
        filled,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}
