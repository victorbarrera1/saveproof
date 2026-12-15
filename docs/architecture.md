# Architecture

```
            +-------------+        +------------------+
 CLI  ----> |             |        | drivers/         |
 (cli.ts)   |  engine.ts  | -----> |  playwright.ts   |  real Chromium, one context per session
 MCP  ----> | verifySave  |        |  jsdom.ts        |  no browser, scripts run in-process
 (mcp/)     |             |        +------------------+
            +------+------+
                   |  optional        +------------------+
                   +----------------> | demo-app/        |  synthetic profile app, 5 scenarios
                   |                  +------------------+
                   v
            report.ts (JSON v1, human text)  --->  emit.ts (@playwright/test file)
```

## Flow of one check

1. **Config** (`config.ts`): validated with zod; `${env:NAME}` references are resolved
   only when a value is typed into the page, and checked before any browser starts.
2. **Driver selection** (`drivers/index.ts`): `auto` uses Playwright when Chromium is
   installed. It falls back to jsdom only for the built-in demo, never for your URL,
   because jsdom runs the page's scripts inside the SaveProof process.
3. **Primary session**: clean context, sign in, open the page, read the previous value.
4. **Write**: a unique value (`valuePrefix` + time + random hex, never equal to the
   previous value) is typed and the save control clicked. The deadline clock starts at
   the click. Non-GET requests after the click are recorded (origin and path only).
5. **Confirmation**: waits for `expectedMessage` (optionally inside `messageSelector`).
   A missing confirmation is a warning, not a failure: the checks decide.
6. **Checks**, each polled every `pollIntervalMs` until it sees the new value or the
   deadline passes, with at least one attempt:
   - `reload`: reload the same page in the primary session.
   - `fresh-session` (account scope): a second context with nothing copied signs in
     again. If that sign-in fails the check is `inconclusive`.
   - `server-reader` (optional): GET a JSON endpoint from the fresh session (or the
     primary one in device scope) and read one field with a JSON Pointer.
7. **Verdict** (`engine.ts` `decide`): any required check `fail` gives `fail`;
   otherwise any `inconclusive` gives `inconclusive`; otherwise `pass`.
   `misleadingConfirmation` is true when the confirmation was shown and the verdict is `fail`.

## Privacy

- Values written are synthetic. For your own URLs the previous value is not copied into
  the report (`previousRedacted: true`); observations are only `new`, `old`, `other` or `missing`.
- URLs in the report keep origin and path, never query strings or fragments.
- Credentials stay in environment variables. The emitted test reads `process.env` too.

## Why two drivers

The environment this release was built in could not download Chromium, and CI or
agents often run in the same situation. The jsdom driver keeps the demo, the unit and
integration tests, and the MCP test runnable anywhere. A shared contract test
(`test/integration/driver-contract.ts`) runs against both drivers; the Playwright run
needs Chromium and is skipped (reported as skipped) without it.
