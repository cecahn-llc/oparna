/**
 * The launchd agent's shared parts — used by `install-agent.mjs` and `uninstall-agent.mjs`.
 *
 * Everything that decides *what* gets written is a plain function here, so it is unit-tested
 * (`agent.test.ts`); the scripts only do the file and launchctl work around it.
 */

import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const LABEL = 'dev.oparna';
export const DEFAULT_PORT = 3939;

/** `PORT` from the environment (`.env` included, via `--env-file-if-exists`), else 3939. */
export function port(env = process.env.PORT) {
  const n = Number.parseInt(String(env ?? '').trim(), 10);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : DEFAULT_PORT;
}

/** The agent is launchd, so macOS only. Says so and exits rather than failing somewhere confusing. */
export function requireMac(platform = process.platform) {
  if (platform === 'darwin') return;
  console.error(
    `oparna's background agent uses launchd, which is macOS only (this is ${platform}). Nothing was changed.\n` +
      'oparna itself is macOS only — see README.md § Platform.',
  );
  process.exit(1);
}
/** launchd's own floor. Appended after the tools' dirs, so a tool on PATH always wins. */
export const SYSTEM_PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
/** What oparna shells out to under launchd. `node` runs it; the rest are its subprocesses. */
export const TOOLS = ['gh', 'tmux', 'claude', 'node'];

/** Where the rendered plist is installed. */
export function plistPath(home = homedir(), label = LABEL) {
  return join(home, 'Library', 'LaunchAgents', `${label}.plist`);
}

/** The launchctl domain for this login session. */
export function domain(uid = process.getuid?.() ?? 0) {
  return `gui/${uid}`;
}

/** Escape a value for an XML text node. Paths can in principle carry `&` or `<`. */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Fill `{{KEY}}` placeholders. Every placeholder must be given and every value is XML-escaped —
 * a placeholder left in the output would be a plist launchd rejects at load, far from the cause.
 *
 * @param {string} template
 * @param {Record<string, string | number>} vars
 */
export function renderPlist(template, vars) {
  const out = template.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => {
    if (!(key in vars)) throw new Error(`no value for ${whole} in the plist template`);
    return escapeXml(vars[key]);
  });
  return out;
}

/**
 * The agent's PATH: the directories the tools were found in, in TOOLS order, then the system
 * dirs, de-duplicated.
 *
 * @param {Record<string, string | null>} found tool → absolute path, or null when missing
 */
export function buildPath(found) {
  const dirs = Object.values(found)
    .filter((p) => typeof p === 'string' && p)
    .map((p) => dirname(p));
  return [...new Set([...dirs, ...SYSTEM_PATH])].join(':');
}

function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** First `name` on a PATH string, or null. */
export function findOnPath(name, pathValue = process.env.PATH ?? '') {
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, name);
    if (isExecutable(file)) return file;
  }
  return null;
}

/**
 * Where `name` lives: this process's PATH first (npm passes the caller's shell PATH through), then
 * the user's login shell, which catches a tool only a profile puts on PATH.
 */
export function locate(name) {
  const direct = findOnPath(name);
  if (direct) return direct;
  const shell = process.env.SHELL || '/bin/zsh';
  try {
    const out = execFileSync(shell, ['-lc', `command -v ${name}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    }).trim();
    const line = out.split('\n').pop() ?? '';
    return line.startsWith('/') && isExecutable(line) ? line : null;
  } catch {
    return null;
  }
}

/** Whether argv asks for a dry run. */
export function isDryRun(argv = process.argv.slice(2)) {
  return argv.includes('--dry-run') || argv.includes('-n');
}

/** A command as a copy-pasteable line, for dry runs and logs. */
export function show(file, args) {
  return [file, ...args].map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ');
}
