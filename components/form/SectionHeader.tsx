export type SectionHeaderProps = {
  children: React.ReactNode;
};

/**
 * A section band inside a sheet — design.pen §3.6.
 *
 * The band is `bg`, darker than the `surface-sunken` sheet around it, so a section reads as a
 * groove cut into the sheet rather than a card stacked on it.
 */
export function SectionHeader({ children }: SectionHeaderProps) {
  return (
    <div className="w-full bg-bg pt-[13px] pr-[16px] pb-[5px] pl-[16px]">
      <h3 className="text-[11px] font-bold tracking-[0.6px] text-text-faint uppercase">
        {children}
      </h3>
    </div>
  );
}
