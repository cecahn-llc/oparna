# Contributing

Thanks for wanting to help. oparna is small and opinionated, so open an issue to talk about anything
bigger than a bug fix before you build it.

## Setup

macOS, Node 22.9+ (`.nvmrc`), git and the GitHub CLI logged in. Follow the README's Quickstart, then:

```bash
npm test             # vitest
npm run lint
npm run typecheck
npm run build
```

CI runs all four on every pull request, on macOS.

## What a good pull request looks like

- **One change, with tests.** Put pure logic apart from I/O (see `lib/gate.ts` and `proxy.ts`, or
  `lib/machine/remoteStart.ts` and `remoteStartView.ts`) so it can be unit-tested, and add tests beside
  it as `*.test.ts`.
- **Schema changes** go through `npm run db:generate`, and the migration is committed with the change.
  Say in the PR what happens to existing data.
- **Never route around the sign-in gate** (`proxy.ts`). A new route or server action is protected
  automatically; keep it that way.
- **Never shell out with a string.** Use `execFile`/`spawn` with argument arrays (`lib/machine/runGroup.ts`),
  and re-resolve anything a request names against what oparna discovered.
- **Fixtures use made-up names** (`acme/app`, `octo-org/tools`, `alice`), never a real person, org or repo.

## Platform

oparna is macOS-only on purpose (launchd, `lsof`, tmux). Changes that only matter on other platforms
are unlikely to be merged. If you need one, open an issue first.
