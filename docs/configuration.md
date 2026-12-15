# Configuration reference

The JSON Schema is in [`schema/saveproof.config.schema.json`](../schema/saveproof.config.schema.json)
and is printed by `saveproof schema`. It is generated from the same validator the CLI
and the MCP server use.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `version` | `1` | required | Config format version |
| `name` | string | none | Label shown in the output |
| `target` | `{ "baseUrl": "https://..." }` or `{ "demo": "<scenario>", "writeDelayMs"?: n }` | required | Your app, or the built-in demo |
| `page` | path starting with `/` | required | Page that holds the form |
| `field` | CSS selector | required | The `input`/`textarea` to change |
| `saveButton` | CSS selector | required | Control that saves |
| `expectedMessage` | string | none | Confirmation text the app shows after saving |
| `messageSelector` | CSS selector | none | Where to look for it (needs `expectedMessage`) |
| `scope` | `device` or `account` | `device` | `account` adds the clean signed-in session check |
| `deadlineMs` | 0..120000 | 5000 | How long after the click the value may take to appear |
| `pollIntervalMs` | 50..10000 | 250 | Wait between attempts |
| `valuePrefix` | string | `saveproof-` | Start of the synthetic value |
| `login` | object | none (demo: built in) | `path`, `steps` (`fill`/`click`), `success` (`selector` and/or `text`). Required for `account` scope on your URL |
| `serverReader` | `{ "path", "pointer" }` | none | JSON endpoint and RFC 6901 pointer to the saved field |
| `timeouts` | `{ navigationMs, actionMs }` | 15000, 5000 | Per navigation and per action |

Values in login `fill` steps may contain `${env:NAME}`. A missing variable stops the run
with exit code 3 before any browser starts.

Demo scenarios: `correct`, `http200-logic-error`, `local-only`, `delayed-write`,
`invalid-session`. Examples for each are in [`examples/`](../examples/).
