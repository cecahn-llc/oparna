import { REPO_HUE_TEXT_CLASS, type RepoHue } from '@/lib/design';

/**
 * Background and label are the SAME hue — the label at full strength, the background at 10%.
 *
 * The design file carried a second, darker palette for tag backgrounds and for the swatches in the
 * colour picker, which meant the screen where you assign a repo's colour showed colours the list
 * never drew. Resolved 2026-07-30 to one palette: what you pick is what you see.
 */
const TAG_BG_CLASS: Record<RepoHue, string> = {
  1: 'bg-repo-1/10',
  2: 'bg-repo-2/10',
  3: 'bg-repo-3/10',
  4: 'bg-repo-4/10',
  5: 'bg-repo-5/10',
  6: 'bg-repo-6/10',
  7: 'bg-repo-7/10',
  8: 'bg-repo-8/10',
};

export type RepoTagProps = {
  name: string;
  hue: RepoHue;
  /**
   * `card` is the tag on a Connections project card; `row` is the tighter chip on the Repo colours
   * screen. Nothing else — the Issues and PRs planes use a dot plus a mono name, never this tag.
   */
  variant?: 'card' | 'row';
};

/**
 * The tinted repo tag — design.pen §3.11B. **Connections plane only.**
 *
 * A repo reads as a dot in a list and as a tinted tag in Connections, and the two are not
 * interchangeable: the tag is loud enough to be the subject of a card, and far too loud to repeat
 * on every row of a list. No leading icon — the file has one and it is disabled everywhere.
 */
export function RepoTag({ name, hue, variant = 'card' }: RepoTagProps) {
  const shape =
    variant === 'card' ? 'rounded-[5px] px-[8px] py-[3px]' : 'rounded-[4px] px-[7px] py-[2px]';

  return (
    <span
      className={`inline-flex items-center gap-[5px] ${shape} ${TAG_BG_CLASS[hue]} text-[11px] font-semibold ${REPO_HUE_TEXT_CLASS[hue]}`}
    >
      {name}
    </span>
  );
}

export type RepoTagOverflowProps = {
  count: number;
};

/**
 * The overflow chip that closes a truncated row of repo tags. Deliberately untinted — it stands for
 * "more repos", not for any one repo, so borrowing a hue would be a lie.
 */
export function RepoTagOverflow({ count }: RepoTagOverflowProps) {
  return (
    <span className="inline-flex items-center rounded-[5px] border border-border bg-surface px-[8px] py-[3px] text-[11px] font-medium text-text-faint">
      +{count}
    </span>
  );
}
