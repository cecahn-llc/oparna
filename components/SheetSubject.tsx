/**
 * The block naming what a picker is about to change — frames 6, 7 and 8 all open with it.
 *
 * A picker sheet covers the row you tapped, so without this you are choosing a status for an issue
 * you can no longer see. Two lines, no controls: it is context, not another thing to interact with.
 */
export type SheetSubjectProps = {
  repo: string;
  number: number | null;
  title: string;
};

export function SheetSubject({ repo, number, title }: SheetSubjectProps) {
  return (
    <div className="flex w-full flex-col gap-[3px] border-b border-border px-[16px] pt-[10px] pb-[13px]">
      <span className="font-mono text-[11px] text-text-dim">
        {repo}
        {number === null ? '' : ` #${number}`}
      </span>
      <p className="text-[15px] leading-[1.3] text-text">{title}</p>
    </div>
  );
}
