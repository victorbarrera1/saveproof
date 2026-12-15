# JSON output (schema version 1.0)

`saveproof verify --format json` prints one JSON object on stdout; `--out file` writes
the same object to a file. The MCP tool returns it as `structuredContent.report`.

`schemaVersion` changes when a field is renamed or removed, or a reason code changes
meaning. New fields and new reason codes may appear within 1.x.

Key fields:

- `verdict`: `pass`, `fail` or `inconclusive`.
- `reason`: `persisted`, `not_persisted_after_reload`, `not_visible_in_fresh_session`,
  `server_reader_mismatch`, `deadline_exceeded`, `primary_login_failed`,
  `fresh_session_login_failed`, `page_unavailable`, `field_not_found`,
  `save_button_not_found`, `action_failed`, `server_reader_unavailable`.
- `misleadingConfirmation`: the app showed the confirmation and the verdict is `fail`.
- `checks[]`: `name`, `required`, `result` (`pass`/`fail`/`inconclusive`/`skipped`),
  `attempts[]` (`atMs` since the click, `observed` = `new`/`old`/`other`/`missing`,
  optional `httpStatus`), `firstSeenAtMs`.
- `writes[]`: non-GET requests after the click (method, origin + path, status).
- `values.previous` is `null` and `previousRedacted` is `true` for your own URLs.

Real example from the demo (`examples/profile.json`, `--deadline 600`, start of the file):

```json
{
  "schemaVersion": "1.0",
  "tool": {
    "name": "saveproof",
    "version": "0.1.2"
  },
  "name": "Profile display name (HTTP 200 with a logic error)",
  "verdict": "fail",
  "reason": "not_persisted_after_reload",
  "summary": "The app said \"Saved\", but the new value was gone after reloading the page (waited 600 ms).",
  "misleadingConfirmation": true,
  "scope": "account",
  "deadlineMs": 600,
  "pollIntervalMs": 250,
  "target": {
    "kind": "demo",
    "scenario": "http200-logic-error"
  },
  "page": "/profile",
  "driver": {
    "requested": "jsdom",
    "used": "jsdom",
    "reason": "requested",
    "detail": "jsdom (no browser binary; trusted local apps only)"
  },
  "values": {
    "written": "saveproof-mxofi2bs-70fa7c",
    "previous": "Ada Example",
    "previousRedacted": false
  },
  "confirmation": {
    "expected": "Saved",
    "shown": true,
    "atMs": 55
  },
  "writes": [
    {
      "method": "POST",
      "url": "http://127.0.0.1:45311/api/profile",
      "status": 200
  ...
```
