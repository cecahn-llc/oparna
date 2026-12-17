export type TextAreaProps = React.ComponentPropsWithoutRef<'textarea'>;

/**
 * A multi-line input inside a sheet — design.pen §3.6. The text input plus a fixed 60px height.
 *
 * Not resizable: the sheet's height is the composition, and a drag handle would let the user break
 * it. Long bodies scroll inside the 60px.
 */
export function TextArea({ className, ...props }: TextAreaProps) {
  const filled = props.placeholder ? '[&:not(:placeholder-shown)]:border-accent' : '';

  return (
    <textarea
      className={[
        'h-[60px] w-full resize-none rounded-[8px] border border-border-strong bg-bg px-[12px] py-[10px] text-[14px] leading-[1.35] font-normal text-text placeholder:text-text-faint focus:border-accent focus:outline-none',
        filled,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}
