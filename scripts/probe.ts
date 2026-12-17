#!/usr/bin/env node
/**
 * `npm run probe` — check the credential without starting the app.
 *
 * Same code path the server runs at boot, so a green probe here means a green boot there.
 */

import { checkToken } from '../lib/auth';
import { probe } from '../lib/github/probe';

const SOURCE_LABEL = { gh: 'gh login', env: '.env GITHUB_TOKEN' } as const;

async function main(): Promise<void> {
  // Sign-in first: without a usable OPARNA_TOKEN the app serves nothing, whatever GitHub says.
  const signin = checkToken();
  if (signin.ok) console.log('sign-in: OPARNA_TOKEN set');
  else console.error(`sign-in: ${signin.problem}`);

  let result;
  try {
    result = await probe();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  console.log(`token source: ${result.source ? SOURCE_LABEL[result.source] : '(none)'}`);
  if (result.scopes) {
    console.log(`token scopes: ${result.scopes.join(', ') || '(none)'}`);
  } else if (result.source) {
    console.log('token scopes: (no x-oauth-scopes header — cannot verify)');
  }
  if (result.login) console.log(`  ✓ reads GitHub as ${result.login}`);
  for (const warning of result.warnings) console.log(`  ! ${warning}`);

  if (result.ok && !signin.ok) {
    console.error('\nprobe failed: GitHub is fine, but oparna will not serve until OPARNA_TOKEN is set.');
    process.exit(1);
  }
  if (result.ok) {
    console.log(`\nprobe ok — oparna reads GitHub as ${result.login} via ${result.source === 'gh' ? 'gh' : '.env'}.`);
    return;
  }

  console.error('\nprobe failed:');
  if (!signin.ok) console.error(`  • ${signin.problem}`);
  for (const problem of result.problems) console.error(`  • ${problem}`);
  console.error('\nSee README.md § Setup.');
  process.exit(1);
}

void main();
