import { QueryLink } from '@/components/Search';
import { REPO_HUE_CLASS, hueFor, type RepoHue } from '@/lib/design';
import { listHref, type ListPosition, type ListTab } from '@/lib/listUrl';
import { TAG_KEYS, TAG_NAME, type TagKey } from '@/lib/tags';

/** The pill shape every filter control shares — tabs, repo chips, and #72's tag chips. */
export const PILL_BASE =
  'shrink-0 rounded-[14px] border px-[11px] py-[5px] text-[12px] font-semibold whitespace-nowrap';
export const PILL_ON = `${PILL_BASE} border-transparent bg-accent text-accent-fg`;
export const PILL_OFF = `${PILL_BASE} border-border-strong bg-bg text-text-dim`;

export type FilterChip = { repo: string; name: string; hue: RepoHue; count: number };

export type ListFiltersProps = {
  tab: ListTab;
  /** The list's current position — every link here is a change to one part of it. */
  position: ListPosition;
  /** Visible repos with something on this tab, in display order. */
  chips: readonly FilterChip[];
  /** Sits beside the Active / Done toggle on its row — the tag chips (#72). */
  tags?: React.ReactNode;
  /** Rows between the toggle row and the repo chips — the search box (#73). */
  children?: React.ReactNode;
};

/** The quiet row both chip rows share: one line, scrolling sideways, scrollbar hidden. */
export const CHIP_ROW =
  'flex items-center gap-[7px] overflow-x-auto px-[16px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

/**
 * A two-part toggle — one bordered control with a filled half, so it reads as "which of these two"
 * rather than as two more chips in a row of chips.
 */
export function SegmentedToggle({
  label,
  options,
}: {
  label: string;
  options: readonly { key: string; label: string; href: string; on: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex shrink-0 items-center rounded-[9px] border border-border-strong bg-surface p-[2px]"
    >
      {options.map((o) => (
        <QueryLink
          key={o.key}
          href={o.href}
          aria-current={o.on ? 'page' : undefined}
          className={`rounded-[7px] px-[14px] py-[4px] text-[12px] font-semibold whitespace-nowrap ${
            o.on ? 'bg-accent text-accent-fg shadow-sm' : 'text-text-dim hover:text-text'
          }`}
        >
          {o.label}
        </QueryLink>
      ))}
    </nav>
  );
}

export type RepoChipLink = FilterChip & { href: string; on: boolean };

/**
 * The repo chips: All, then one per repo with its dot and count. Each is a link the caller built,
 * so the same row serves Issues / PRs (`listHref`) and the machine screens (their own URLs).
 */
export function RepoChipRow({
  allHref,
  chips,
}: {
  allHref: string;
  chips: readonly RepoChipLink[];
}) {
  if (chips.length === 0) return null;
  const none = !chips.some((c) => c.on);
  return (
    <div role="group" aria-label="Repos" className={CHIP_ROW}>
      <QueryLink href={allHref} aria-current={none ? 'true' : undefined} className={none ? PILL_ON : PILL_OFF}>
        All
      </QueryLink>
      {chips.map((chip) => (
        <QueryLink
          key={chip.repo}
          href={chip.href}
          aria-current={chip.on ? 'true' : undefined}
          title={chip.repo}
          className={`${chip.on ? PILL_ON : PILL_OFF} flex items-center gap-[6px]`}
        >
          <span className={`size-[6px] shrink-0 rounded-full ${REPO_HUE_CLASS[chip.hue]}`} />
          {chip.name}
          <span className={chip.on ? 'opacity-70' : 'text-text-faint'}>{chip.count}</span>
        </QueryLink>
      ))}
    </div>
  );
}

/**
 * Put the selected chips first, so what is filtering the list is on screen rather than scrolled
 * off to the right. A selected repo with nothing here still gets a chip, or only All could clear it.
 */
export function selectedFirst(
  chips: readonly FilterChip[],
  selected: ReadonlySet<string>,
): FilterChip[] {
  const picked: FilterChip[] = [...selected].map(
    (repo) =>
      chips.find((c) => c.repo === repo) ?? {
        repo,
        name: repo.split('/')[1] ?? repo,
        hue: hueFor(repo),
        count: 0,
      },
  );
  return [...picked, ...chips.filter((c) => !selected.has(c.repo))];
}

/**
 * The filter bar (#71): the Active / Done toggle with the tag chips beside it, the search box, then
 * a sideways-scrolling row of repo chips.
 *
 * **Every control is a link, not a button.** The filter is URL state like everything else on the
 * list, so it survives a reload and the bar stays a server component. Repo chips are multi-select
 * toggles writing `repo=`; All clears them.
 */
export function ListFilters({ tab, position, chips, tags, children }: ListFiltersProps) {
  const state = position.state ?? 'active';
  const selected = new Set(position.repos ?? []);

  const toggle = (repo: string) =>
    listHref(tab, {
      ...position,
      repos: selected.has(repo)
        ? [...selected].filter((r) => r !== repo)
        : [...selected, repo],
    });

  return (
    <div className="flex w-full flex-col gap-[8px] pb-[10px]">
      <div className={CHIP_ROW}>
        <SegmentedToggle
          label="Tab"
          options={(['active', 'done'] as const).map((s) => ({
            key: s,
            label: s === 'active' ? 'Active' : 'Done',
            href: listHref(tab, { ...position, state: s }),
            on: state === s,
          }))}
        />
        {tags ? (
          <>
            <span aria-hidden className="mx-[2px] h-[18px] w-px shrink-0 bg-border-strong" />
            {tags}
          </>
        ) : null}
      </div>

      {children}

      <RepoChipRow
        allHref={listHref(tab, { ...position, repos: [] })}
        chips={selectedFirst(chips, selected).map((c) => ({
          ...c,
          href: toggle(c.repo),
          on: selected.has(c.repo),
        }))}
      />
    </div>
  );
}

/**
 * The tag chips (#72): In progress · Later · Discuss, passed to `ListFilters` as `tags` so they sit
 * on the toggle's row.
 *
 * **Single-select.** Tapping a chip shows only that tag; tapping it again, or another, clears or
 * swaps it — three fixed tags read better as "which one?" than as a set. It combines with the tab
 * and the repo chips (AND). A URL with several `tag=`s still works and narrows to all of them.
 *
 * Counts are within the repo filter, before the tag filter, so each chip says what tapping it shows.
 */
export function TagChips({
  tab,
  position,
  counts,
}: {
  tab: ListTab;
  position: ListPosition;
  counts: Record<TagKey, number>;
}) {
  const selected = new Set(position.tags ?? []);
  return (
    <div role="group" aria-label="Tags" className="flex shrink-0 items-center gap-[7px]">
      {TAG_KEYS.map((tag) => {
        const on = selected.has(tag);
        return (
          <QueryLink
            key={tag}
            href={listHref(tab, { ...position, tags: on ? [] : [tag] })}
            aria-current={on ? 'true' : undefined}
            className={on ? PILL_ON : PILL_OFF}
          >
            {TAG_NAME[tag]}{' '}
            <span className={on ? 'opacity-70' : 'text-text-faint'}>{counts[tag]}</span>
          </QueryLink>
        );
      })}
    </div>
  );
}
