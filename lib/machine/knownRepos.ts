import 'server-only';

import { db } from '@/db';
import { repoColours, repos } from '@/db/schema';
import type { KnownRepo } from './repoFilter';

/** Every discovered repo's main checkout and colour, for the machine screens' repo chips. */
export async function knownRepos(): Promise<KnownRepo[]> {
  const [rows, colours] = await Promise.all([
    db.select({ repo: repos.repo, path: repos.path }).from(repos),
    db.select().from(repoColours),
  ]);
  const hue = new Map(colours.map((c) => [c.repo, c.hue]));
  return rows.map((r) => ({ ...r, hue: hue.get(r.repo) ?? null }));
}
