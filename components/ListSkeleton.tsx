/**
 * What a list route shows while it is being fetched.
 *
 * **Its real job is not reassurance, it is making prefetch possible at all.** Every list route is
 * `force-dynamic`, and in the App Router a dynamic route with no loading boundary has nothing
 * prefetchable: measured before this existed, a real navigation transferred 39,945 bytes while the
 * prefetch a `<Link>` actually fired returned 237. The loading boundary is the static shell that
 * gives the router something to cache and something to paint.
 *
 * Second job: with no boundary, React holds the PREVIOUS screen completely unchanged for the whole
 * round trip — no spinner, no dimming, nothing. Tapping a tab and watching the old tab sit there is
 * indistinguishable from the tap not registering, which is what invites a second tap.
 *
 * **Shaped like the list rather than a spinner**, because a skeleton whose proportions do not match
 * what arrives reads as a flash of broken layout — worse than nothing. These are the row and header
 * heights the real list uses.
 */
function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-[4px] bg-border-strong ${className}`} />;
}

export function ListSkeleton({ title }: { title: string }) {
  return (
    <div aria-busy aria-label={`Loading ${title}`}>
      <header className="sticky top-0 z-30 w-full border-b border-border bg-bg">
        <div className="flex w-full items-center justify-between gap-[10px] pt-[8px] pr-[16px] pb-[9px] pl-[16px]">
          {/*
            The title is a BAR, not text: the skeleton is shared with screens whose titles it does not
            know. The name survives for screen readers on the wrapper's aria-label.
          */}
          <div className="flex items-center gap-[10px]">
            <Bar className="h-[29px] w-[30px]" />
            <Bar className="h-[18px] w-[124px]" />
          </div>
          <Bar className="h-[28px] w-[84px]" />
        </div>
        {/* The filter bar: Active / Done, then the repo chips (#71). */}
        <div className="flex w-full items-center gap-[7px] px-[16px] pb-[8px]">
          <Bar className="h-[26px] w-[58px]" />
          <Bar className="h-[26px] w-[52px]" />
        </div>
        <div className="flex w-full items-center gap-[7px] px-[16px] pb-[10px]">
          <Bar className="h-[26px] w-[36px]" />
          <Bar className="h-[26px] w-[92px]" />
          <Bar className="h-[26px] w-[120px]" />
          <Bar className="h-[26px] w-[80px]" />
        </div>
      </header>

      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="border-b border-border px-[16px] py-[13px]">
          <Bar className={`h-[14px] ${['w-4/5', 'w-3/5', 'w-11/12', 'w-2/3', 'w-3/4', 'w-1/2'][i]}`} />
          <Bar className="mt-[7px] h-[9px] w-[72px]" />
        </div>
      ))}
    </div>
  );
}
