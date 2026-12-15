import { existsSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = process.cwd();
const serverPath = join(root, "dist", "mcp", "server.js");

interface ToolResult {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: { report?: { verdict: string; reason: string }; playwrightTest?: string };
}

describe("saveproof MCP server over stdio", () => {
  let client: Client;
  let stderr = "";

  beforeAll(async () => {
    if (!existsSync(serverPath)) throw new Error("Run `npm run build` first (npm run test:mcp does it).");
    const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], cwd: root, stderr: "pipe" });
    transport.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    client = new Client({ name: "saveproof-test-client", version: "1.0.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client?.close();
  });

  it("initializes and lists verify_save with an input schema", async () => {
    expect(client.getServerVersion()?.name).toBe("saveproof");
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "verify_save");
    expect(tool).toBeDefined();
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(["config", "configPath", "driver", "scope", "deadlineMs", "emitTest"]),
    );
  });

  it("fails the misleading save of the demo (config file)", async () => {
    const res = (await client.callTool({
      name: "verify_save",
      arguments: { configPath: "examples/profile.json", driver: "jsdom", deadlineMs: 800, emitTest: true },
    })) as ToolResult;
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent?.report?.verdict).toBe("fail");
    expect(res.structuredContent?.report?.reason).toBe("not_persisted_after_reload");
    expect(res.content[0]?.text).toMatch(/^FAIL /);
    expect(res.structuredContent?.playwrightTest).toContain("@playwright/test");
  });

  it("passes the fixed demo (inline config)", async () => {
    const res = (await client.callTool({
      name: "verify_save",
      arguments: {
        driver: "jsdom",
        config: { version: 1, target: { demo: "correct" }, page: "/profile", field: "#display-name", saveButton: "#save", scope: "account" },
      },
    })) as ToolResult;
    expect(res.structuredContent?.report?.verdict).toBe("pass");
  });

  it("returns a tool error for invalid arguments without crashing", async () => {
    const res = (await client.callTool({
      name: "verify_save",
      arguments: { configPath: "examples/profile.json", config: { version: 1 } },
    })) as ToolResult;
    expect(res.isError).toBe(true);
    expect(res.content[0]?.text).toContain("exactly one of config or configPath");
    const bad = (await client.callTool({ name: "verify_save", arguments: { config: { version: 2 } } })) as ToolResult;
    expect(bad.isError).toBe(true);
    expect(bad.content[0]?.text).toContain("Invalid config argument");
  });

  it("logs to stderr only", () => {
    expect(stderr).toContain("saveproof-mcp:");
  });
});
