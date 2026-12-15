#!/usr/bin/env node
/**
 * 20-second demo: two saves that say "Saved" but are lost, then the fixed app.
 * Exits 0 only when SaveProof gives the expected verdict in every case.
 */
import { parseConfig, type DemoScenario } from "./config.js";
import { DRIVER_CHOICES, type DriverChoice } from "./drivers/index.js";
import { verifySave } from "./engine.js";
import { formatHuman, type Verdict } from "./report.js";

interface Case {
  title: string;
  scenario: DemoScenario;
  expected: Verdict;
}

const CASES: Case[] = [
  { title: "1/3 Bug: server answers HTTP 200 with {ok:false}, page still says Saved", scenario: "http200-logic-error", expected: "fail" },
  { title: "2/3 Bug: value kept only in localStorage, then sign in from a clean browser", scenario: "local-only", expected: "fail" },
  { title: "3/3 Fix: the same form with a real server write", scenario: "correct", expected: "pass" },
];

const arg = process.argv.indexOf("--driver");
const driver = (arg > 0 ? process.argv[arg + 1] : "auto") as DriverChoice;
if (!DRIVER_CHOICES.includes(driver)) {
  process.stderr.write(`demo: --driver must be one of ${DRIVER_CHOICES.join(", ")}\n`);
  process.exit(3);
}

let unexpected = 0;
for (const c of CASES) {
  process.stdout.write(`\n=== ${c.title}\n`);
  const config = parseConfig({
    version: 1,
    name: `demo ${c.scenario}`,
    target: { demo: c.scenario },
    page: "/profile",
    field: "#display-name",
    saveButton: "#save",
    expectedMessage: "Saved",
    messageSelector: "#status",
    scope: "account",
    deadlineMs: 1500,
  });
  const report = await verifySave(config, { driver });
  process.stdout.write(`${formatHuman(report)}\n`);
  const ok = report.verdict === c.expected;
  if (!ok) unexpected += 1;
  process.stdout.write(`--> expected ${c.expected.toUpperCase()}, got ${report.verdict.toUpperCase()}: ${ok ? "detector right" : "UNEXPECTED"}\n`);
}

process.stdout.write(
  unexpected === 0
    ? "\nDemo OK: SaveProof caught both false \"Saved\" messages and passed the fix.\n"
    : `\nDemo FAILED: ${unexpected} unexpected verdict(s).\n`,
);
process.exitCode = unexpected === 0 ? 0 : 1;
