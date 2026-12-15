# Contributing to SaveProof

Thanks for helping. SaveProof is small on purpose: one engine, a CLI and an MCP
server that share it.

## Set up

```bash
npm ci
npm run build
npx playwright install chromium   # optional locally, required for the Playwright tests
npm test                          # unit + integration (Playwright tests skip without Chromium)
npm run test:mcp                  # builds, then an MCP client talks to the server
npm run demo                      # must end with "Demo OK" and exit 0
npm run typecheck
```

Node.js 22.22 or newer. CI runs the same commands on Node 22 and 24 with Chromium installed.

## Layout

| Path | What |
| --- | --- |
| `src/engine.ts` | The check: sign in, write, reload, fresh session, server reader, verdict |
| `src/drivers/` | `playwright` (real Chromium) and `jsdom` (no browser) behind one interface |
| `src/demo-app/` | Synthetic profile app with five scenarios, used by tests and the demo |
| `src/cli.ts`, `src/mcp/server.ts` | The two front ends |
| `src/emit.ts` | Writes the reusable `@playwright/test` file |
| `test/unit`, `test/integration`, `test/mcp` | Vitest projects |

## Adding a scenario or a check

1. Reproduce the bug in `src/demo-app/server.ts` as a new scenario, with synthetic data only.
2. Add a failing case to `test/integration/engine.test.ts`.
3. Change the engine until it gives the right verdict, and add a reason code in
   `src/report.ts` if none fits. Reason codes are part of the versioned JSON output:
   adding one is fine, renaming one needs a new `schemaVersion`.
4. Run the driver contract (`test/integration/driver-contract.ts`) against both drivers.

## Rules

- Never put real personal data, tokens or credentials in tests, examples or reports.
- stdout belongs to results (CLI) or MCP messages (server). Logs go to stderr.
- Keep the CLI exit codes in `src/errors.ts` and `docs/exit-codes.md` in sync.
- Do not claim a client is supported in docs until someone has run it and recorded the
  evidence in `docs/compatibility.md`.

## Git workflow

- Branch from `develop` as `feature/<topic>`; merge back with `git merge --no-ff`.
- `main` only receives `release/x.y.z` branches; releases are tagged `vx.y.z`.
- Small commits, one topic each, message format `type(scope): description`
  (`feat`, `fix`, `docs`, `test`, `chore`, `refactor`).

## Good first task

Support `<select>` fields: read the selected option, pick a different existing option
instead of typing a value, and add a demo scenario plus tests for it.
