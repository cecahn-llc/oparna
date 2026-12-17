#!/usr/bin/env node
/**
 * Stop oparna's launchd agent and remove its plist: `npm run uninstall-agent [-- --dry-run]`.
 * Leaves the checkout, its database and the logs alone.
 */

import { spawnSync } from 'node:child_process';
import { lstatSync, rmSync } from 'node:fs';

import { LABEL, domain, isDryRun, plistPath, requireMac, show } from './lib/agent.mjs';

requireMac();

const target = plistPath();
const bootout = ['bootout', `${domain()}/${LABEL}`];

let present = false;
try {
  lstatSync(target);
  present = true;
} catch {
  // already gone
}

if (isDryRun()) {
  console.log('--dry-run: would run:');
  console.log(`  ${show('launchctl', bootout)}   # not-loaded is fine`);
  console.log(present ? `  rm ${target}` : `  (no ${target} to remove)`);
  process.exit(0);
}

const r = spawnSync('launchctl', bootout, { encoding: 'utf8' });
console.log(r.status === 0 ? `stopped ${LABEL}` : `${LABEL} was not loaded`);
if (present) {
  rmSync(target);
  console.log(`removed ${target}`);
} else {
  console.log(`no ${target} to remove`);
}
