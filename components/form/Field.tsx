export type FieldProps = {
  /** Rendered uppercase by CSS, so pass it in normal case. */
  label: string;
  /**
   * Sits UNDER the control — frame 9 puts "linked to <project>" below the repo select, where
   * it reads as a consequence of the choice rather than an instruction before it.
   */
  caption?: string;
  /** Ties the label to a control with this id. Omit for controls that are buttons, not inputs. */
  htmlFor?: string;
  children: React.ReactNode;
};

/**
 * Label + control + caption inside a sheet — design.pen §3.6.
 */
export function Field({ label, caption, htmlFor, children }: FieldProps) {
  const labelClass = 'text-[11px] font-semibold tracking-[0.5px] text-text-faint uppercase';

  return (
    <div className="flex w-full flex-col gap-[6px]">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
      {children}
      {caption ? <p className="text-[11px] font-normal text-text-faint">{caption}</p> : null}
    </div>
  );
}
