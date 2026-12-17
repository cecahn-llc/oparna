/**
 * tmux commands a person pastes into a shell on this machine — one spelling, wherever oparna shows
 * one (#62).
 *
 * The session name is quoted only when it needs it, so the common `oparna-20261117-0930` reads
 * exactly as typed, and a name with a space or a quote still pastes as one argument.
 */
export function tmuxTarget(session: string): string {
  return /^[A-Za-z0-9._:-]+$/.test(session) ? session : `'${session.replace(/'/g, `'\\''`)}'`;
}

export function attachCommand(session: string): string {
  return `tmux attach -t ${tmuxTarget(session)}`;
}

export function killCommand(session: string): string {
  return `tmux kill-session -t ${tmuxTarget(session)}`;
}
