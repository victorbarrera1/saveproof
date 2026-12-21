# SaveProof

**Did the form really save?** SaveProof types a unique value into a form, presses
save, and then checks that the value is still there after a reload and, if you ask
for account scope, after signing in again from a clean browser. A green "Saved"
toast is not proof. SaveProof gives you a verdict with the evidence.

[Leer en español](README.es.md)

![saveproof demo in the terminal](docs/demo.gif)

```text
$ saveproof verify --config examples/local-only-account.json --driver jsdom
FAIL  Saved only in localStorage, account scope
  The app said "Saved", but a clean browser signed in to the same account still sees the old value. The change only lives on this device.

  scope: account   deadline: 3000 ms   driver: jsdom
  wrote: "saveproof-mxoffv3b-9774e4"   previous: "Ada Example"
  confirmation "Saved": shown after 3 ms
  writes: none (no request left the page)

  PASS         reload         New value seen 15 ms after saving.
                              seen: new@15ms
  FAIL         fresh-session  After the deadline it still shows the previous value (12 attempts).
                              seen: old@105ms old@369ms old@635ms old@898ms old@1180ms old@1447ms old@1710ms old@1974ms old@2237ms old@2503ms old@2771ms old@3011ms
  total: 3248 ms
```

That is real output from the synthetic demo app that ships with SaveProof (exit code 1).
The same form with the bug fixed (trimmed):

```text
PASS  Profile display name (fixed)
  The new value was still there after a reload and in a clean signed-in browser (visible 159 ms after saving).

  scope: account   deadline: 3000 ms   driver: jsdom
  confirmation "Saved": shown after 55 ms
  writes: POST /api/profile -> 200

  PASS         reload         New value seen 71 ms after saving.
  PASS         fresh-session  New value seen 159 ms after saving.
```

## What it catches

| Bug | What the user sees | SaveProof verdict |
| --- | --- | --- |
| Server answers HTTP 200 with `{"ok": false}`, page trusts `res.ok` | "Saved", old value after reload | **fail** `not_persisted_after_reload` |
| Value written only to `localStorage` | "Saved", survives reload, gone on another device | device scope **pass**, account scope **fail** `not_visible_in_fresh_session` |
| Write queued and applied later | "Saved", old value for a moment | **pass** if it lands within the deadline, otherwise **fail** |
| Second sign-in rejected | cannot tell | **inconclusive** `fresh_session_login_failed` |
| Server reader disagrees with the page | page looks right, API is stale | **fail** `server_reader_mismatch` |

How it works:

1. Opens a clean browser context, signs in with your configured steps, opens the page.
2. Reads the current value and types a new synthetic one that is guaranteed different.
3. Clicks save and waits for your confirmation text (if you set one).
4. **Reload check:** reloads until the new value shows or the deadline passes.
5. **Fresh-session check** (account scope): a second context with no copied cookies or
   storage signs in to the same test account and looks again, with bounded retries.
6. **Server reader** (optional): GET a JSON endpoint and compare one field by JSON Pointer.
7. Prints the verdict, the sequence of observations with times, and can write a
   reusable `@playwright/test` file that reproduces the check (`--emit-test`).

## Install

Prerequisites: Node.js 22.22 or newer, npm. For real browsers, Chromium for Playwright.

SaveProof is not published to npm yet. From a clone:

```bash
npm ci
npm run build
npx playwright install chromium      # once, for checking your own apps
node dist/cli.js --help
```

Quick checks that need no browser download:

```bash
npm test             # unit + integration tests
npm run demo         # the 20-second demo: two false "Saved" messages and the fix
npm run test:mcp     # MCP client <-> server over stdio
```

## Use it on your app

Create a config (full schema in [`schema/saveproof.config.schema.json`](schema/saveproof.config.schema.json),
reference in [docs/configuration.md](docs/configuration.md)):

```json
{
  "$schema": "./node_modules/saveproof/schema/saveproof.config.schema.json",
  "version": 1,
  "name": "Nickname on the settings page",
  "target": { "baseUrl": "http://localhost:3000" },
  "page": "/settings",
  "field": "input[name=nickname]",
  "saveButton": "button[type=submit]",
  "expectedMessage": "Changes saved",
  "scope": "account",
  "deadlineMs": 5000,
  "login": {
    "path": "/login",
    "steps": [
      { "action": "fill", "selector": "#email", "value": "${env:APP_TEST_EMAIL}" },
      { "action": "fill", "selector": "#password", "value": "${env:APP_TEST_PASSWORD}" },
      { "action": "click", "selector": "button[type=submit]" }
    ],
    "success": { "text": "Signed in" }
  },
  "serverReader": { "path": "/api/me", "pointer": "/nickname" }
}
```

```bash
APP_TEST_EMAIL=test@example.test APP_TEST_PASSWORD=... \
  node dist/cli.js verify --config saveproof.json --emit-test
```

Use a **test account**: SaveProof really changes the field. Credentials come from
environment variables and are never written to the report or the emitted test.

Options: `--format json` (versioned report on stdout, see [docs/json-output.md](docs/json-output.md)),
`--driver auto|playwright|jsdom`, `--scope device|account`, `--deadline <ms>`,
`--out report.json`, `--emit-test`, `--emit-test-file <path>`.

Exit codes: `0` pass, `1` fail, `2` inconclusive, `3` usage or config error,
`4` environment (for example Chromium missing), `5` internal error. Details in
[docs/exit-codes.md](docs/exit-codes.md).

## MCP server

The same engine runs as a local stdio MCP server with one tool, `verify_save`
(arguments: `config` or `configPath`, `driver`, `scope`, `deadlineMs`, `emitTest`).
Logs go to stderr; stdout carries only MCP messages.

Configs for each client are in [examples/clients/](examples/clients/):

| Client | Copy to |
| --- | --- |
| Claude Code | `.mcp.json` in your project, or `claude mcp add saveproof -- node /ABSOLUTE/PATH/TO/saveproof/dist/mcp/server.js` |
| OpenAI Codex | `.codex/config.toml` (trusted project) or `~/.codex/config.toml` |
| Cursor | `.cursor/mcp.json` or `~/.cursor/mcp.json` |
| Google Antigravity | `.agents/mcp_config.json` in the workspace or `~/.gemini/config/mcp_config.json` |

Claude Code example:

```json
{
  "mcpServers": {
    "saveproof": {
      "type": "stdio",
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/saveproof/dist/mcp/server.js"]
    }
  }
}
```

Compatibility status: the protocol is tested with the official MCP SDK client
(`npm run test:mcp`). **None of the four clients has been verified by hand yet**;
see [docs/compatibility.md](docs/compatibility.md).

## Drivers

- `playwright`: real Chromium, one fresh browser context per session. Default for your own URLs.
- `jsdom`: no browser download. Runs the page's scripts in-process, so use it only
  for the built-in demo or an app you trust. It has no layout engine and no CSS
  visibility beyond inline `display:none`/`hidden`. `auto` falls back to it only for
  the built-in demo.

## Why not just ...

- **A Playwright test that waits for the toast**: that is exactly the check that
  passes on these bugs. SaveProof checks the value after a reload and from a second,
  clean session, with a deadline for delayed writes.
- **Playwright MCP / browser agents**: they give an agent generic clicks; the agent
  has to remember to reload, open a clean context, sign in again and retry. SaveProof
  makes that one call with a stable verdict and JSON.
- **Argus `verify_persistence`, vibe-testing**: closest tools found; they reload a page
  or rely on UI heuristics, without a clean second session, deadline or emitted test.
  Comparison in [docs/alternatives.md](docs/alternatives.md).

## Limitation

SaveProof checks one text-like field per run (`input`/`textarea` value). Checkboxes,
selects, rich text editors and file uploads are not supported yet, and sign-in must
be expressible as fill and click steps (no CAPTCHA, SSO popups or one-time codes).

## More

- [Architecture](docs/architecture.md) · [Configuration](docs/configuration.md) ·
  [JSON output](docs/json-output.md) · [Exit codes](docs/exit-codes.md)
- [20-second demo script](docs/demo-script.md) · [Roadmap](docs/roadmap.md)
- [Contributing](CONTRIBUTING.md) · License: [MIT](LICENSE)
