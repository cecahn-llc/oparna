/**
 * A broken credential must never read as "you have no work".
 *
 * Names each specific problem, because an empty list with no explanation is the exact failure #3
 * was written to prevent. Shared by both list screens so they say it the same way.
 */
export function CredentialStrip({ problems }: { problems: string[] | null }) {
  if (!problems || problems.length === 0) return null;
  return (
    <div className="border-b border-border bg-warn-bg px-[16px] py-[10px]">
      <p className="text-[12px] font-semibold text-warn-tx">GitHub credential problem</p>
      <ul className="mt-[4px] flex flex-col gap-[3px]">
        {problems.map((p) => (
          <li key={p} className="text-[12px] leading-[1.35] text-warn-tx">
            {p}
          </li>
        ))}
      </ul>
      <p className="mt-[5px] text-[11px] text-warn-tx opacity-80">
        The list below is the last good read. Run <code>gh auth login</code> on the machine oparna
        runs on, then restart it. See README.md § Setup.
      </p>
    </div>
  );
}
