# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.2] - 2026-12-15

### Fixed
- Playwright driver: the HTTP status of the write is recorded when the response
  arrives, so a fast `requestfinished` event no longer reports "no response".
- The emitted Playwright test documents that it runs inside a Playwright project, and
  CI runs it with its own `playwright.config.ts`.

## [0.1.1] - 2026-12-15

### Security
- Development dependency Vitest updated from 3.2.7 to 5.1.2. `npm audit` reported two
  critical advisories in tinypool and one moderate in @vitest/mocker. They affected
  only running the test suite; the runtime dependencies had none.

## [0.1.0] - 2026-12-15

### Added
- Engine `verifySave`: unique synthetic value, save, confirmation wait, reload check,
  fresh signed-in session check (account scope), optional JSON server reader, bounded
  polling until a deadline, verdicts `pass` / `fail` / `inconclusive` with reason codes.
- CLI `saveproof` with `verify`, `schema` and `demo-app`; human and versioned JSON
  output (schema 1.0); documented exit codes 0-5.
- MCP stdio server `saveproof-mcp` with the tool `verify_save`.
- Drivers: Playwright (Chromium) and jsdom (no browser, trusted local apps only).
- Synthetic demo app with five scenarios and a 20-second demo (`npm run demo`).
- Emission of a reusable `@playwright/test` file (`--emit-test`).
- Config JSON Schema, examples, client configs for Claude Code, Codex, Cursor and
  Antigravity (not verified in those clients yet), CI workflow.
