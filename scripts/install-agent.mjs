#!/usr/bin/env node
/**
 * Install oparna's launchd agent: `npm run install-agent [-- --dry-run]`.
 *
 * Renders `deploy/oparna.plist.template` with this checkout's path, the node binary, and a PATH
 * built from wherever `gh`, `tmux`, `claude` and `node` live, writes it to
 * ~/Library/LaunchAgents/dev.oparna.plist, (re)loads it with launchctl, and waits for the app to
 * answer on `PORT` (default 3939). Safe to re-run — that is how a pulled template change is applied.
 *
 * `--dry-run` prints the rendered plist and the commands, and touches nothing.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LABEL,
  TOOLS,
  buildPath,
  domain,
  isDryRun,
  locate,
  plistPath,
  port,
  renderPlist,
  requireMac,
  show,
} from './lib/agent.mjs';

requireMac();
const PORT = port();

const dryRun = isDryRun();
const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = plistPath();
const logDir = join(homedir(), 'Library', 'Logs');

// ── Find the tools ───────────────────────────────────────────────────────────
const found = Object.fromEntries(TOOLS.map((t) => [t, locate(t)]));
// The PATH-found node, not process.execPath: under Homebrew execPath is the versioned Cellar path,
// which disappears on the next `brew upgrade node` and would take the agent down with it.
const node = found.node ?? process.execPath;
found.node = node;

const missing = TOOLS.filter((t) => !found[t]);
for (const t of TOOLS) console.log(`  ${t.padEnd(7)} ${found[t] ?? 'NOT FOUND'}`);
if (missing.length) {
  console.warn(
    `\nwarning: ${missing.join(', ')} not found on PATH or in your login shell. oparna will start, ` +
      `but whatever needs ${missing.length === 1 ? 'it' : 'them'} will fail under launchd ` +
      `(gh: GitHub sign-in; tmux and claude: Remote Start and Resume). Install, then re-run this.\n`,
  );
}

const nextBin = join(repoDir, 'node_modules', '.bin', 'next');
const buildId = join(repoDir, '.next', 'BUILD_ID');
for (const [file, fix] of [
  [nextBin, 'npm install'],
  [buildId, 'npm run build'],
]) {
  try {
    lstatSync(file);
  } catch {
    console.warn(`warning: ${file} is missing — run \`${fix}\` first or the agent will crash-loop.`);
  }
}

// ── Render ───────────────────────────────────────────────────────────────────
const template = readFileSync(join(repoDir, 'deploy', 'oparna.plist.template'), 'utf8');
const plist = renderPlist(template, {
  LABEL,
  NODE: node,
  REPO_DIR: repoDir,
  PORT,
  PATH: buildPath(found),
  LOG_DIR: logDir,
});

const bootout = ['bootout', `${domain()}/${LABEL}`];
const bootstrap = ['bootstrap', domain(), target];

if (dryRun) {
  console.log(`\n--dry-run: would write ${target}:\n`);
  process.stdout.write(plist);
  console.log('\n--dry-run: would run:');
  console.log(`  ${show('launchctl', bootout)}   # not-loaded is fine`);
  console.log(`  ${show('launchctl', bootstrap)}`);
  console.log(`  then wait up to 30s for http://127.0.0.1:${PORT}/`);
  process.exit(0);
}

// ── Write ────────────────────────────────────────────────────────────────────
mkdirSync(dirname(target), { recursive: true });
// An older install symlinked the checkout's plist here. Writing through that link would overwrite
// the repo file, so remove the link and write a regular file in its place.
try {
  if (lstatSync(target).isSymbolicLink()) {
    rmSync(target);
    console.log(`replaced the symlink at ${target} with a generated file`);
  }
} catch {
  // not there yet
}
writeFileSync(target, plist);
console.log(`wrote ${target}`);
execFileSync('plutil', ['-lint', target], { stdio: 'inherit' });

// ── Load ─────────────────────────────────────────────────────────────────────
// bootout fails when it isn't loaded, which is fine. It returns before the process has fully gone,
// and an immediate bootstrap can then fail with "Input/output error" — so retry it briefly.
spawnSync('launchctl', bootout, { stdio: 'ignore' });
let loaded = false;
let lastErr = '';
for (let i = 0; i < 10 && !loaded; i++) {
  const r = spawnSync('launchctl', bootstrap, { encoding: 'utf8' });
  loaded = r.status === 0;
  lastErr = (r.stderr || '').trim();
  if (!loaded) await new Promise((r) => setTimeout(r, 1000));
}
if (!loaded) {
  console.error(`launchctl bootstrap failed: ${lastErr}`);
  process.exit(1);
}
console.log(`loaded ${LABEL}`);

// ── Check it answers ─────────────────────────────────────────────────────────
const url = `http://127.0.0.1:${PORT}/`;
const deadline = Date.now() + 30_000;
let status = null;
while (Date.now() < deadline) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    status = res.status;
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
  }
}
if (status === null) {
  console.error(`${url} did not answer within 30s. Logs: ${join(logDir, 'oparna.error.log')}`);
  process.exit(1);
}
console.log(`${url} answered ${status} — oparna is running under launchd.`);
