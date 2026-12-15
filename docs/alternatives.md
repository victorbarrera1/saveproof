# Alternatives and how SaveProof differs

Researched on 2026-12-15 from the projects' public READMEs. Nothing below was run
side by side; it compares documented behaviour.

| | SaveProof | Argus `verify_persistence` | vibe-testing | Playwright MCP | Toast-only E2E test |
| --- | --- | --- | --- | --- | --- |
| Purpose | One verdict: did the save persist | One tool inside a larger browser-session MCP server | Exploratory UI testing heuristics | Generic browser control for agents | Whatever the author wrote |
| Reload check | Yes, with retries until a deadline | Fresh page load, looks for text | Not documented | Agent must do it | Usually no |
| Clean second session with fresh sign-in | Yes (account scope), nothing copied | Optional clearing of storage in the same browser | No | Agent must do it | Rarely |
| Eventual consistency | Bounded polling, deadline from the click | No | No | No | Ad-hoc waits |
| Server reader (API vs page) | JSON Pointer check | No | API errors as a heuristic | No | Sometimes |
| "Can't tell" outcome | `inconclusive` when sign-in fails | No | No | No | Test just fails |
| Reusable regression test | Emits `@playwright/test` | No | No | No | It is the test |
| Works without a browser download | jsdom driver for the demo and trusted local apps | No | No | No | No |
| Language / runtime | Node.js, CLI + MCP | Python MCP | Node.js MCP | Node.js MCP | any |

Sources:
- Argus: https://github.com/chriswu727/argus
- vibe-testing: https://github.com/AishwaryShrivastav/vibe-testing
- Playwright MCP: https://github.com/microsoft/playwright-mcp

Where SaveProof is weaker: it checks one field per run, needs sign-in expressed as fill
and click steps, and does not explore the app on its own. Use an exploratory tool to
find forms; use SaveProof to prove a specific save.
