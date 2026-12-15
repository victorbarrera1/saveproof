# Client compatibility

| Client | Version | OS | Tool detected | `verify_save` call | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| MCP SDK client (`@modelcontextprotocol/sdk` 1.32.2) | 1.32.2 | Linux | yes | fail on demo bug, pass on fix, tool error on bad args | `npm run test:mcp`, 5/5 tests | Protocol verified |
| Claude Code | not run | - | - | - | - | Pending, not verified |
| OpenAI Codex | not run | - | - | - | - | Pending, not verified |
| Cursor | not run | - | - | - | - | Pending, not verified |
| Google Antigravity | not run | - | - | - | - | Pending, not verified |

The SDK row proves the server speaks MCP over stdio. It does not prove that a given
client loads the config or shows the tool.

## How to verify a client

1. `npm ci && npm run build` in the SaveProof folder.
2. Copy the file from `examples/clients/<client>/` and replace the absolute paths.
3. Restart the client and check that `saveproof` and its tool `verify_save` are listed.
4. Ask: "Use verify_save with configPath examples/profile.json and driver jsdom."
5. Expected: verdict `fail`, reason `not_persisted_after_reload`. Then the same with
   `examples/profile-fixed.json`: verdict `pass`.
6. Record client version, OS, what was listed, the result and a screenshot path here.
