import type { ListItem } from './design';
import { LABEL_TAGS, type LabelTag, type TagKey } from './tags';

/**
 * What the row menu offers for one item — decided here, as data, so the rules can be tested without
 * rendering a menu.
 *
 * Since #71 there is no Status and no Priority: the menu is the issue's own state (close as done or
 * not planned, or reopen), the Later / Discuss toggles (#72), and the way out to GitHub.
 */
export type MenuGroups = {
  /** `close` offers Done / Not planned; `reopen` offers Reopen; null offers neither (a PR). */
  state: 'close' | 'reopen' | null;
  /** The settable tags, each with whether the item carries it now. In progress is never here. */
  tags: { tag: LabelTag; on: boolean }[];
  github: string | null;
};

export type MenuInput = Pick<ListItem, 'state' | 'closable' | 'url'> & {
  tags?: readonly TagKey[];
};

export function menuGroups(item: MenuInput): MenuGroups {
  const state = !item.closable ? null : item.state === 'CLOSED' ? 'reopen' : 'close';
  const tags = LABEL_TAGS.map((tag) => ({ tag, on: (item.tags ?? []).includes(tag) }));
  return { state, tags, github: item.url };
}
