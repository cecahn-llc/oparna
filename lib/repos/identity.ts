import 'server-only';

import { graphqlPartial } from '@/lib/github/client';
import type { Identity, Identities } from './canonical';

/**
 * Ask GitHub which repository each name is — its numeric id and current name — as the `gh` login.
 *
 * Discovery calls this only for names it can't place from the table: a checkout whose origin names
 * something no row answers to. That is rare (a rename, a repointed origin, a second clone under an
 * old name), so it is one small request on the scans that need it and none on the rest. Answers
 * are remembered for an hour, so a checkout that keeps an old name isn't asked about every scan.
 *
 * The answer per name is an `Identity`, `null` when GitHub says no such repo is visible, or absent
 * when it couldn't say (network, rate limit). Absent is "don't know", and discovery changes nothing
 * on a don't-know.
 */

const TTL_MS = 60 * 60 * 1000;
const BATCH = 25;

declare global {
  var __oparnaRepoIdentity: Map<string, { at: number; value: Identity | null }> | undefined;
}

function cache() {
  globalThis.__oparnaRepoIdentity ??= new Map();
  return globalThis.__oparnaRepoIdentity;
}

type Raw = { databaseId: number | null; nameWithOwner: string } | null;

export async function lookupIdentities(names: readonly string[]): Promise<Identities> {
  const out: Identities = new Map();
  const now = Date.now();
  const ask: string[] = [];
  for (const name of new Set(names.map((n) => n.toLowerCase()))) {
    const hit = cache().get(name);
    if (hit && now - hit.at < TTL_MS) out.set(name, hit.value);
    else ask.push(name);
  }

  for (let i = 0; i < ask.length; i += BATCH) {
    const batch = ask.slice(i, i + BATCH);
    const params: string[] = [];
    const fields: string[] = [];
    const variables: Record<string, string> = {};
    batch.forEach((name, j) => {
      const [owner, repo] = name.split('/');
      params.push(`$o${j}: String!`, `$n${j}: String!`);
      variables[`o${j}`] = owner;
      variables[`n${j}`] = repo;
      fields.push(`r${j}: repository(owner: $o${j}, name: $n${j}) { databaseId nameWithOwner }`);
    });
    try {
      const { data, errors } = await graphqlPartial<Record<string, Raw>>(
        `query RepoIdentity(${params.join(', ')}) { ${fields.join(' ')} }`,
        variables,
      );
      batch.forEach((name, j) => {
        const raw = data[`r${j}`];
        const err = errors.find((e) => e.path?.[0] === `r${j}`);
        let value: Identity | null | undefined;
        if (raw && raw.databaseId != null) value = { id: raw.databaseId, canonical: raw.nameWithOwner };
        else if (!raw && (!err || err.type === 'NOT_FOUND')) value = null;
        if (value === undefined) return; // couldn't say
        out.set(name, value);
        cache().set(name, { at: now, value });
      });
    } catch (err) {
      console.error(
        `[repos] couldn't ask GitHub about ${batch.join(', ')}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return out;
}
