# oparna

A phone-friendly cockpit for everything you have checked out. oparna finds the GitHub repos on your Mac,
mirrors their issues and pull requests into one list you can filter and act on, and starts or resumes
[Claude Code](https://docs.claude.com/en/docs/claude-code) Remote Control sessions in any of them. That
means you can pick up work from your phone.

There's nothing to connect: your checkouts are the configuration. GitHub stays the system of record, and
oparna is a view and a dispatcher over it, never a replacement.

<img src="docs/screenshot.png" alt="Rows from the oparna issue list: each issue's title and number, its repo, its owner, and a merged pull request" width="360">

> [!WARNING]
> **oparna runs things on your machine.** Anyone signed in to it can:
>
> - read every private issue and pull request your GitHub login can see, and edit issues as you
> - clone any repo your login can reach
> - start **Claude Code in auto permission mode** (`claude --permission-mode auto --remote-control`) in
>   any listed repo or folder, where it can edit files and run commands without asking
> - stop dev servers and Claude sessions, remove worktrees and delete merged branches
>
> Sign-in is a single shared token (`OPARNA_TOKEN`), and the app listens on **every network
> interface**. Over plain `http://` on a shared network (office, café), the token and the session
> cookie travel unencrypted. Reach it over [Tailscale](https://tailscale.com), ideally through
> `tailscale serve` for HTTPS. See [Security](#security) and [SECURITY.md](SECURITY.md).

## Platform

**macOS only.** The background agent is launchd, and the Machine page reads processes with `lsof`
and `ps` as macOS ships them. The issue and PR lists might work elsewhere, but nothing else is tested
or supported.

**Required:** Node 22.9 or newer, git, and the [GitHub CLI](https://cli.github.com/) (`gh`), logged in.
**Optional:** `tmux` and `claude` (logged in to a claude.ai account with Remote Control) are needed only
for Remote Start and Resume. Tailscale is needed only to reach oparna from another device.

## Quickstart

```bash
git clone https://github.com/cecahn-llc/oparna.git && cd oparna
npm install
cp .env.example .env && sed -i '' "s|^OPARNA_TOKEN=.*|OPARNA_TOKEN=$(openssl rand -base64 32)|" .env
npm run db:migrate
npm run dev
```

Open http://localhost:3000 and sign in with the `OPARNA_TOKEN` from `.env`. oparna signs in to GitHub
with your `gh` login (`gh auth login` if you haven't). It lists the repos it finds under `~/code`; set
`SCAN_ROOTS` in `.env` if your code lives elsewhere.

`npm run probe` checks the sign-in token and the GitHub credential without starting anything.

## What it does

- **Issues and PRs.** Every open issue and pull request across your repos, mirrored locally so the list
  is instant. Filter by repo, search, open one in a sheet, edit it, or capture a new one. A poll keeps
  the mirror fresh, and the header says how fresh it is.
- **Repos** (Settings → Repos). The GitHub checkouts found under `SCAN_ROOTS` (three folders deep;
  worktrees fold into their main checkout). Recently active ones show by default, and Hide/Show
  overrides that per repo. **Folders** adds directories that aren't GitHub repos (a notes folder, a
  project with no remote) as Remote Start targets. They must be inside your home folder.
- **Machine:**
  - **Local:** what's running, grouped into lanes by repo and worktree: dev servers (with links to
    open them), Claude sessions, and the branch and PR each one is on. Stop a lane, or reap a merged
    one (remove the worktree and delete the branch).
  - **Remote Start:** start a Claude Code Remote Control session in any listed repo or folder, in place
    or in a fresh scratch worktree, in a detached tmux session. You get the session's claude.ai link.
    New worktrees go in `<checkout>-worktrees/` and link back the main checkout's untracked `.env`,
    `.env.local`, `.dev.vars`, `.mcp.json` and `.secrets` (see `OPARNA_WORKTREE_LINKS`).
  - **Sessions:** resume a stored Claude Code session as a Remote Control session, for example after
    a reboot killed every tmux session.

Remote Start drives Claude Code's terminal UI: it answers the folder-trust prompt and reads the
Remote Control banner for the link. **A Claude Code update can change that UI and break starting.**
The strings it relies on are in `lib/machine/launchPane.ts`.

## Configuration

Everything lives in `.env` (copy `.env.example`). Only `OPARNA_TOKEN` is required.

| Variable | Default | What it does |
|---|---|---|
| `OPARNA_TOKEN` | — (required) | The sign-in secret, 32+ characters. Changing it signs out every device. |
| `GITHUB_TOKEN` | the `gh` login | A GitHub token to use instead of `gh` (needs the `repo` scope). |
| `PORT` | `3939` | The port `npm start` and the launchd agent listen on. |
| `SCAN_ROOTS` | `~/code` | Where to look for checkouts, colon-separated. |
| `DEV_BASE_URL` | the host you browsed to | The host used in links to dev servers on other ports. Also needed to use `npm run dev` from another device: the dev server only hydrates pages for hosts it trusts. |
| `OPARNA_WORKTREE_LINKS` | `.env,.env.local,.dev.vars,.mcp.json,.secrets` | What new worktrees link back to the checkout. Empty links nothing. Linking `node_modules` is possible but shares installs: an `npm install` in the worktree changes the checkout's. | |
| `DATABASE_URL` | `./oparna.db` | The SQLite mirror. |

## Running it all the time

For daily use, run the production build under **launchd**, so it starts at login and restarts if it
dies:

```bash
npm run build
npm run db:migrate
npm run install-agent        # writes the plist, loads it, waits for the app to answer
```

`install-agent` renders `deploy/oparna.plist.template` into `~/Library/LaunchAgents/dev.oparna.plist`
with this machine's values: the checkout's path, your `node`, the port, and a `PATH` built from
wherever it finds `gh`, `tmux`, `claude` and `node` (it warns if one is missing).
`npm run install-agent -- --dry-run` prints the plist and the commands without touching anything.

| Task | Command |
|---|---|
| Status / pid | `launchctl print gui/$(id -u)/dev.oparna \| grep -E 'state\|pid'` |
| Restart after a rebuild | `launchctl kickstart -k gui/$(id -u)/dev.oparna` |
| Stop and remove | `npm run uninstall-agent` |
| Logs | `tail -f ~/Library/Logs/oparna.log` (errors: `oparna.error.log`) |

- **Rebuilding doesn't restart it.** Follow `npm run build` with `launchctl kickstart -k …`.
- **Re-run `install-agent`** after changing `PORT`, moving the checkout, reinstalling Node, or pulling
  a change to the template. The installed plist is a generated copy.
- **Migrations are a manual step.** Run `npm run db:migrate` after pulling, and back up `oparna.db`
  first when a migration drops tables. The mirror rebuilds from GitHub, but your Hide/Show choices, repo
  colours and folders don't.

## Reaching it from a phone

Put the phone and the Mac on the same [Tailscale](https://tailscale.com) tailnet. Then either:

- **open `http://<your-mac's-tailscale-ip>:3939`**, which is WireGuard-encrypted on the wire even though
  the browser says `http://`; or
- **put `tailscale serve` in front** for HTTPS with a real certificate on your Mac's `*.ts.net` name:

  ```bash
  tailscale serve --bg 3939     # HTTPS in front of the app (enable Serve for the tailnet once if asked)
  tailscale serve status        # the URL to open from your phone
  ```

On macOS, the Homebrew `tailscale` CLI can conflict with the Tailscale app and fail with a
`bundleIdentifier` error. Use the app's own binary instead:
`/Applications/Tailscale.app/Contents/MacOS/Tailscale`.

Sign in once per device. The cookie lasts a year, and it is `Secure` when you come in over HTTPS.

## Security

- **Every request is gated.** Pages without the sign-in cookie redirect to `/signin`. Server actions
  and other requests get `401`. With no usable `OPARNA_TOKEN`, nothing is served at all.
- **The token is the only credential.** Treat it like an SSH key to this machine, because that's
  roughly what it is. Use a long random one, and rotate it by changing `.env` and restarting.
- **Commands never go through a shell,** and every repo, folder, process or session a request names is
  re-resolved against what oparna itself found before anything runs.
- **Plain HTTP on an untrusted network exposes the token.** Use Tailscale, preferably with
  `tailscale serve`.

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Development

```bash
npm run dev          # development server (port 3000, or $PORT)
npm test             # vitest
npm run lint && npm run typecheck
```

| Path | What's in it |
|---|---|
| `app/` | Routes: `issues/`, `prs/`, `repos/` (settings), `machine/`, `signin/`, `fixtures/` (design-system page, dev only) |
| `components/` | Shared components: rows, sheets, the nav shell |
| `lib/github/` | The GraphQL client, batched repo reads, mutations, the credential probe |
| `lib/repos/` | Discovery of local checkouts, remote parsing, the visibility rule |
| `lib/machine/` | Processes, lanes, tmux, launching Remote Control sessions |
| `lib/` | Sign-in (`auth.ts`, `gate.ts`), env, URL building, the mirror, the poll, the list |
| `proxy.ts` | The request gate |
| `db/` | `schema.ts` and `migrations/` |
| `scripts/` | Migrate, probe, start, the launchd agent, and `dev/` scripts for exercising the real API |
| `deploy/` | The launchd plist template |

How data flows:

1. **The mirror** (`lib/mirror.ts`) stores what GitHub said about each issue and PR. The poll
   (`lib/poll.ts`) is the only thing that fills it.
2. **The list** (`lib/list.ts`) reads only the mirror, so it's instant and works while a poll is running.
3. **Writes** (`lib/writes.ts`) update the mirror optimistically, confirm with GitHub, and record any
   failure for the next render to show.

Scripts under `scripts/dev/` run with
`node --conditions=react-server --env-file-if-exists=.env --import tsx scripts/dev/<name>.ts`. The
condition is needed because `lib/` guards itself with `server-only`.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[MIT](LICENSE) © Cecahn LLC
