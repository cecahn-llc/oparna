import 'server-only';

import { openPrCount } from './list';
import { buildNavSections, type NavSection } from './navModel';

// Re-exported so server components can keep importing the whole nav from one place.
export * from './navModel';

/**
 * The navigation tree, with its one live number filled in.
 *
 * The shape itself is `buildNavSections` in `navModel.ts` — pure, so it is unit-tested; this only
 * fetches the open-PR count that rides the PRs item.
 */
export async function navSections(): Promise<NavSection[]> {
  return buildNavSections(await openPrCount());
}
