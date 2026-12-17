/**
 * The only place an externally-reachable URL is constructed.
 *
 * The browser usually runs on a different machine than the code — a phone on the tailnet, not the
 * machine serving it. A `localhost` link is therefore dead on arrival, so everything routes through
 * here and never hard-codes one.
 */

import { readEnv } from './env';

/** `host:port` or `[v6]:port` → just the host; a scheme or a trailing slash is dropped too. */
function bareHost(raw: string): string {
  const host = raw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.replace(/:\d+$/, '');
}

/**
 * Build a URL on this machine that opens from the device asking.
 *
 * The host is `DEV_BASE_URL` when set; otherwise `requestHost` — the host the browser used to reach
 * oparna, which by definition resolves from that browser. Only with neither does it fall back to
 * `localhost`, which is right for a browser on this machine and nothing else.
 *
 * @param port         the port the service listens on
 * @param path         optional path, with or without a leading slash
 * @param requestHost  the incoming request's `Host`, port and all
 */
export function machineUrl(port: number, path = '', requestHost?: string | null): string {
  const { devBaseUrl } = readEnv();
  const host = devBaseUrl ? bareHost(devBaseUrl) : requestHost ? bareHost(requestHost) : 'localhost';
  const suffix = path ? (path.startsWith('/') ? path : `/${path}`) : '';
  return `http://${host}:${port}${suffix}`;
}

/** A GitHub issue or PR URL. Everything in oparna links out; nothing here is the system of record. */
export function githubItemUrl(repo: string, number: number, kind: 'issue' | 'pull'): string {
  return `https://github.com/${repo}/${kind === 'pull' ? 'pull' : 'issues'}/${number}`;
}
