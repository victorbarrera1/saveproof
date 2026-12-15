# MCP client configurations

SaveProof's MCP server is a local stdio process: `node dist/mcp/server.js` after
`npm ci && npm run build`. Replace `/ABSOLUTE/PATH/TO/...` in each file, then copy it
to the place below. The server exposes one tool, `verify_save`.

| Client | File in this folder | Copy to | Status |
| --- | --- | --- | --- |
| Claude Code | `claude-code/.mcp.json` | `<project>/.mcp.json` (shared) or `claude mcp add saveproof -- node /ABSOLUTE/PATH/TO/saveproof/dist/mcp/server.js` | Pending, not verified |
| OpenAI Codex | `codex/.codex/config.toml` | `<project>/.codex/config.toml` (trusted projects) or `~/.codex/config.toml` | Pending, not verified |
| Cursor | `cursor/.cursor/mcp.json` | `<project>/.cursor/mcp.json` or `~/.cursor/mcp.json` | Pending, not verified |
| Google Antigravity | `antigravity/.agents/mcp_config.json` | `<workspace>/.agents/mcp_config.json` or `~/.gemini/config/mcp_config.json` | Pending, not verified |

"Pending, not verified" means the file follows each client's documented format, but
nobody has yet loaded it in that client and called the tool. The protocol itself is
tested by `npm run test:mcp` (an MCP SDK client initializes the server, lists tools
and calls `verify_save`), which proves the server speaks MCP over stdio, not that a
given client accepts the config. See `docs/compatibility.md` for how to verify one.

## Try it from the agent

Ask the agent, for example:

> Use saveproof's verify_save with configPath "examples/profile.json" and driver "jsdom".

`configPath` is resolved from the server's working directory. Use an absolute path if
the client starts the server somewhere else.
