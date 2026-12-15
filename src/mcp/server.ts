#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfigFile, parseConfig, type SaveProofConfig } from "../config.js";
import { DRIVER_CHOICES, type DriverChoice } from "../drivers/index.js";
import { emitPlaywrightTest } from "../emit.js";
import { verifySave, type VerifyOptions } from "../engine.js";
import { ConfigError, EnvironmentError } from "../errors.js";
import { formatHuman } from "../report.js";
import { VERSION } from "../version.js";

/** Everything the server prints goes to stderr: stdout carries only MCP messages. */
const log = (line: string): void => {
  process.stderr.write(`saveproof-mcp: ${line}\n`);
};

export const verifySaveInput = {
  config: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Inline SaveProof config object (same format as the CLI config file). Give this or configPath."),
  configPath: z
    .string()
    .min(1)
    .optional()
    .describe("Path to a SaveProof JSON config file, relative to the server's working directory. Give this or config."),
  driver: z
    .enum(DRIVER_CHOICES as unknown as [DriverChoice, ...DriverChoice[]])
    .default("auto")
    .describe("auto uses Chromium when installed; jsdom runs without a browser for the built-in demo or a trusted local app."),
  scope: z.enum(["device", "account"]).optional().describe("Override the config's scope."),
  deadlineMs: z.number().int().min(0).max(120_000).optional().describe("Override the config's deadline in milliseconds."),
  emitTest: z.boolean().default(false).describe("Also return a reusable @playwright/test spec that repeats this check."),
};

const inputObject = z.object(verifySaveInput);
export type VerifySaveArgs = z.infer<typeof inputObject>;

async function resolveConfig(args: VerifySaveArgs, cwd: string): Promise<SaveProofConfig> {
  if ((args.config === undefined) === (args.configPath === undefined)) {
    throw new ConfigError("Give exactly one of config or configPath.");
  }
  if (args.config !== undefined) return parseConfig(args.config, "config argument");
  return loadConfigFile(resolve(cwd, args.configPath as string));
}

export function createServer(cwd = process.cwd()): McpServer {
  const server = new McpServer({ name: "saveproof", version: VERSION });
  server.registerTool(
    "verify_save",
    {
      title: "Verify that a form really saved",
      description:
        "Types a unique synthetic value into a form field, presses save, then checks that the value survives a page reload " +
        "and, for account scope, a fresh sign-in from a clean browser with no copied cookies or storage. Retries until the " +
        "deadline to allow delayed writes. Returns verdict pass, fail or inconclusive with the observed sequence and timings. " +
        "Use the built-in demo target ({\"demo\": \"http200-logic-error\"} etc.) to try it without an app.",
      inputSchema: verifySaveInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const config = await resolveConfig(args, cwd);
        const overrides: NonNullable<VerifyOptions["overrides"]> = {};
        if (args.scope !== undefined) overrides.scope = args.scope;
        if (args.deadlineMs !== undefined) overrides.deadlineMs = args.deadlineMs;
        const report = await verifySave(config, { driver: args.driver, log, overrides });
        const content: { type: "text"; text: string }[] = [
          { type: "text", text: formatHuman(report) },
          { type: "text", text: JSON.stringify(report, null, 2) },
        ];
        const structured: Record<string, unknown> = { report };
        if (args.emitTest) {
          const test = emitPlaywrightTest({ ...config, ...overrides }, report);
          content.push({ type: "text", text: test });
          structured.playwrightTest = test;
        }
        return { content, structuredContent: structured };
      } catch (err) {
        const known = err instanceof ConfigError || err instanceof EnvironmentError;
        const message = known ? (err as Error).message : `Internal error: ${(err as Error).message}`;
        if (!known) log((err as Error).stack ?? String(err));
        return { isError: true, content: [{ type: "text", text: message }] };
      }
    },
  );
  return server;
}

function isMain(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  log(`v${VERSION} ready on stdio (tool: verify_save)`);
}
