import { Info } from 'lucide-react';

export type FootnoteProps = {
  children: React.ReactNode;
};

/**
 * The explanatory note that closes a sheet — design.pen §3.6.
 *
 * It says what the sheet will actually do to GitHub. That is the one piece of copy that stops a
 * picker from feeling like a guess, so it is a component rather than an afterthought.
 */
export function Footnote({ children }: FootnoteProps) {
  return (
    <div className="flex w-full items-start gap-[6px] px-[16px] pt-[13px]">
      <Info size={13} aria-hidden className="shrink-0 text-text-faint" />
      <p className="text-[11px] leading-[1.4] font-normal text-text-faint">{children}</p>
    </div>
  );
}
