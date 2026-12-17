# oparna

A Next.js (App Router) app with a local SQLite mirror (drizzle). It finds the GitHub checkouts on this
machine, mirrors their issues and pull requests, and launches Claude Code Remote Control sessions in tmux.
macOS only. See README.md for setup and CONTRIBUTING.md for how changes are made.

## Commands

- `npm run dev` — development server
- `npm test` — vitest, the whole suite
- `npm run lint` · `npm run typecheck`
- `npm run db:generate` after a schema change, `npm run db:migrate` to apply

## Conventions

- **Every request is gated.** `proxy.ts` refuses anything without the sign-in cookie. New pages and server
  actions are protected automatically; never add a route to the gate's exceptions without a reason.
- **Subprocesses never go through a shell.** Use `execFile`/`spawn` with argument arrays (`lib/machine/runGroup.ts`).
  Anything from a request is re-resolved against what oparna itself discovered before it reaches a command.
- **Pure logic lives apart from I/O** (`remoteStart.ts` vs `remoteStartView.ts`, `gate.ts` vs `proxy.ts`) so it
  is unit-tested. Add tests next to the file as `*.test.ts`.
- **Fixtures use neutral names** (`acme/app`, `octo-org/tools`, `alice`). Never a real person, org or repo.
- Externally reachable URLs are built only in `lib/urls.ts`.
