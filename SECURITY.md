# Security

## What oparna can do, and who can make it

oparna is a personal tool that acts on the machine it runs on. A signed-in browser can read and edit
your GitHub issues and pull requests with your GitHub login, clone repos, start Claude Code in **auto
permission mode** in any listed repo or folder, stop processes, and remove worktrees and merged branches.

The access model is deliberately small:

- **One shared secret.** `OPARNA_TOKEN` in `.env` (32+ characters). Every page, server action and request
  is refused without the cookie that signing in with it sets. With no usable token, nothing is served.
- **The cookie is derived from the token** (an HMAC), so it never contains the token. Changing the token
  signs out every device. It is `httpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.
- **The cookie goes to every port on the host you sign in at.** Browsers scope cookies by host, not
  port, so another web server you open on the same host (a dev server from the Machine page) receives
  it too. Don't run servers you don't trust on that host, and rotate `OPARNA_TOKEN` if one might
  have logged it.
- **It listens on every network interface.** Over plain `http://` on a shared network, the token and the
  cookie can be read by anyone on that network. Reach oparna over Tailscale, ideally behind
  `tailscale serve` for HTTPS.
- **No accounts, no roles, no rate limiting** beyond a short delay on a wrong token. Anyone with the
  token has the full reach described above.
- **Subprocesses never go through a shell.** Every repo, folder, process or session a request names is
  re-resolved against what oparna discovered itself before anything runs. Folders must really be inside
  your home folder; symlinks are resolved.

## Reporting a vulnerability

Please report it privately through GitHub's
[private vulnerability reporting](https://github.com/cecahn-llc/oparna/security/advisories/new) for this
repository, not in a public issue. Include what you found, how to reproduce it, and what it lets someone
do. You'll get an acknowledgement as soon as someone has read it. This is a small project, so fixes come
on a best-effort basis.
