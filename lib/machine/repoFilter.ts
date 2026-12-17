import { hueFor, type RepoHue } from '@/lib/design';
import { parseMulti } from '@/lib/listUrl';

/**
 * The repo filter on Running and Stored Sessions — the same chips Issues and PRs have, over the
 * repo bands those screens already group by.
 *
 * Pure, so the chip counts, the filtering and the URLs are pinned by tests. The key in the URL is
 * the band's short name (`?repo=oparna`): it is what the band shows, and two checkouts with one
 * name are rare enough that selecting both together is the right failure.
 */

export type MachineBand = { root: string; name: string; count: number };

/** What a checkout's main path is known as in Settings → Repos, and its colour there. */
export type KnownRepo = { repo: string; path: string; hue?: number | null };

export type MachineChip = { repo: string; name: string; hue: RepoHue; count: number };

/**
 * One chip per band name, in band order, with the band's colour from Issues / PRs when the checkout
 * is a known repo — so oparna is the same colour on every screen — else one derived from its name.
 */
export function machineChips(bands: readonly MachineBand[], known: readonly KnownRepo[]): MachineChip[] {
  const byPath = new Map(known.map((k) => [k.path, k]));
  const chips = new Map<string, MachineChip>();
  for (const band of bands) {
    const prior = chips.get(band.name);
    if (prior) {
      prior.count += band.count;
      continue;
    }
    const k = byPath.get(band.root);
    chips.set(band.name, {
      repo: band.name,
      name: band.name,
      hue: k ? hueFor(k.repo, k.hue) : hueFor(band.name),
      count: band.count,
    });
  }
  return [...chips.values()];
}

/** `repo=` as the URL has it → the selected band names. */
export function selectedRepos(raw: string | string[] | undefined): Set<string> {
  return new Set(parseMulti(raw));
}

/** The bands to draw: all of them with nothing selected, else only the selected names. */
export function keepBands<T extends { name: string }>(bands: readonly T[], selected: ReadonlySet<string>): T[] {
  return selected.size === 0 ? [...bands] : bands.filter((b) => selected.has(b.name));
}

/**
 * A URL for a machine screen. `extra` carries what else the screen keeps in its URL — Stored
 * Sessions' `since` — and `q` survives so a chip tap never clears a search.
 */
export function machineHref(
  path: string,
  repos: Iterable<string>,
  opts: { q?: string | null; extra?: Record<string, string | null | undefined> } = {},
): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.extra ?? {})) if (v) params.set(k, v);
  for (const r of repos) params.append('repo', r);
  if (opts.q && opts.q.trim() !== '') params.set('q', opts.q);
  const s = params.toString();
  return s ? `${path}?${s}` : path;
}

/** The href a chip goes to: its name toggled in or out of the selection. */
export function toggleRepo(selected: ReadonlySet<string>, repo: string): string[] {
  return selected.has(repo) ? [...selected].filter((r) => r !== repo) : [...selected, repo];
}
