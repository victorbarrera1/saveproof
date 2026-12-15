#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { configJsonSchema, DEMO_SCENARIOS, loadConfigFile, type DemoScenario } from "./config.js";
import { startDemoApp } from "./demo-app/server.js";
import { DRIVER_CHOICES, type DriverChoice } from "./drivers/index.js";
import { emitPlaywrightTest } from "./emit.js";
import { verifySave, type VerifyOptions } from "./engine.js";
import { ConfigError, EnvironmentError, EXIT, type ExitCode } from "./errors.js";
import { formatHuman, type SaveProofReport } from "./report.js";
import { VERSION } from "./version.js";

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
}

const HELP = `saveproof ${VERSION}
Checks that a form really saved a change: the new value must survive a reload and,
for account scope, a fresh sign-in from a clean browser.

Usage:
  saveproof verify --config <file> [options]
  saveproof schema
  saveproof demo-app --scenario <name> [--port <n>] [--write-delay <ms>]
  saveproof --help | --version

verify options:
  -c, --config <file>       JSON config (see "saveproof schema")
      --format <fmt>        human (default) or json (versioned report on stdout)
      --driver <name>       auto (default), playwright or jsdom
      --scope <scope>       override the config: device or account
      --deadline <ms>       override the config's deadline in milliseconds
      --out <file>          also write the JSON report to a file
      --emit-test           write a reusable Playwright test of this check
      --emit-test-file <f>  where to write it (default saveproof.spec.ts)

Demo scenarios: ${DEMO_SCENARIOS.join(", ")}

Exit codes:
  0 pass   1 fail   2 inconclusive   3 usage or config error
  4 environment problem (e.g. Chromium missing)   5 internal error

Progress goes to stderr; stdout holds only the result.`;

function usage(message: string): never {
  throw new ConfigError(`${message}\nRun "saveproof --help" for usage.`);
}

function intOption(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) usage(`--${name} must be a whole number of milliseconds, got "${value}"`);
  return Number(value);
}

export function exitCodeFor(report: SaveProofReport): ExitCode {
  if (report.verdict === "pass") return EXIT.PASS;
  if (report.verdict === "fail") return EXIT.FAIL;
  return EXIT.INCONCLUSIVE;
}

async function verifyCommand(args: string[], io: CliIo): Promise<ExitCode> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      config: { type: "string", short: "c" },
      format: { type: "string", default: "human" },
      driver: { type: "string", default: "auto" },
      scope: { type: "string" },
      deadline: { type: "string" },
      out: { type: "string" },
      "emit-test": { type: "boolean", default: false },
      "emit-test-file": { type: "string" },
    },
  });
  if (values.config === undefined) usage("verify needs --config <file>");
  if (values.format !== "human" && values.format !== "json") usage(`--format must be human or json`);
  if (!DRIVER_CHOICES.includes(values.driver as DriverChoice)) usage(`--driver must be one of ${DRIVER_CHOICES.join(", ")}`);
  if (values.scope !== undefined && values.scope !== "device" && values.scope !== "account") {
    usage("--scope must be device or account");
  }
  const deadline = intOption(values.deadline, "deadline");

  const config = await loadConfigFile(resolve(io.cwd, values.config));
  const overrides: NonNullable<VerifyOptions["overrides"]> = {};
  if (values.scope !== undefined) overrides.scope = values.scope as "device" | "account";
  if (deadline !== undefined) overrides.deadlineMs = deadline;

  const report = await verifySave(config, {
    driver: values.driver as DriverChoice,
    log: (line) => io.stderr(`saveproof: ${line}\n`),
    overrides,
  });

  if (values.format === "json") io.stdout(`${JSON.stringify(report, null, 2)}\n`);
  else io.stdout(`${formatHuman(report)}\n`);

  if (values.out !== undefined) {
    const out = resolve(io.cwd, values.out);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
    io.stderr(`saveproof: report written to ${values.out}\n`);
  }
  if (values["emit-test"] || values["emit-test-file"] !== undefined) {
    const file = resolve(io.cwd, values["emit-test-file"] ?? "saveproof.spec.ts");
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, emitPlaywrightTest({ ...config, ...overrides }, report));
    io.stderr(`saveproof: Playwright test written to ${values["emit-test-file"] ?? "saveproof.spec.ts"}\n`);
  }
  return exitCodeFor(report);
}

async function demoAppCommand(args: string[], io: CliIo): Promise<ExitCode> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      scenario: { type: "string" },
      port: { type: "string", default: "4173" },
      "write-delay": { type: "string" },
    },
  });
  const scenario = values.scenario as DemoScenario | undefined;
  if (scenario === undefined || !DEMO_SCENARIOS.includes(scenario)) {
    usage(`demo-app needs --scenario, one of ${DEMO_SCENARIOS.join(", ")}`);
  }
  const port = intOption(values.port, "port") ?? 4173;
  const writeDelayMs = intOption(values["write-delay"], "write-delay");
  const app = await startDemoApp({
    scenario,
    port,
    ...(writeDelayMs !== undefined ? { writeDelayMs } : {}),
    log: (line) => io.stderr(`demo-app: ${line}\n`),
  });
  io.stdout(`SaveProof demo app (${scenario}) listening on ${app.url}\nSign in as ada@example.test / synthetic-password. Press Ctrl+C to stop.\n`);
  await new Promise<void>((done) => {
    const stop = (): void => {
      void app.close().then(done);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
  return EXIT.PASS;
}

/** Runs the CLI and returns the exit code. Never calls process.exit itself. */
export async function run(argv: string[], io: CliIo): Promise<ExitCode> {
  try {
    const [command, ...rest] = argv;
    if (command === undefined || command === "--help" || command === "-h" || command === "help") {
      io.stdout(`${HELP}\n`);
      return command === undefined ? EXIT.USAGE : EXIT.PASS;
    }
    if (command === "--version" || command === "-v") {
      io.stdout(`${VERSION}\n`);
      return EXIT.PASS;
    }
    if (rest.includes("--help") || rest.includes("-h")) {
      io.stdout(`${HELP}\n`);
      return EXIT.PASS;
    }
    switch (command) {
      case "verify":
        return await verifyCommand(rest, io);
      case "schema":
        io.stdout(`${JSON.stringify(configJsonSchema(), null, 2)}\n`);
        return EXIT.PASS;
      case "demo-app":
        return await demoAppCommand(rest, io);
      default:
        return usage(`Unknown command "${command}"`);
    }
  } catch (err) {
    if (err instanceof ConfigError || err instanceof EnvironmentError) {
      io.stderr(`saveproof: ${err.message}\n`);
      return err.exitCode;
    }
    const code = (err as { code?: string }).code;
    if (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS")) {
      io.stderr(`saveproof: ${(err as Error).message}\nRun "saveproof --help" for usage.\n`);
      return EXIT.USAGE;
    }
    io.stderr(`saveproof: internal error: ${(err as Error).stack ?? String(err)}\n`);
    return EXIT.INTERNAL;
  }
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
  const code = await run(process.argv.slice(2), {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
    cwd: process.cwd(),
  });
  process.exitCode = code;
}
