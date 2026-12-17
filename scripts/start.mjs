#!/usr/bin/env node
/**
 * `npm start` — the built app on `PORT` (default 3939), on every interface. Sign-in (`OPARNA_TOKEN`)
 * is what makes listening beyond localhost safe; see README § Security.
 *
 * A script rather than `next start -p 3939` in package.json so `PORT` can come from `.env`: npm
 * expands `$PORT` before `.env` is read.
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

import { port } from './lib/agent.mjs';

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, 'start', '-p', String(port())], { stdio: 'inherit' });
child.on('exit', (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 0)));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
