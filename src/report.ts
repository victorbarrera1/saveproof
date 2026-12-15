import type { DriverChoice } from "./drivers/index.js";
import type { DriverName, WriteRequest } from "./drivers/types.js";

export type Verdict = "pass" | "fail" | "inconclusive";

/**
 * Why the run ended the way it did. Stable identifiers: tools may branch on them.
 * See docs/json-output.md for the meaning of each one.
 */
export type ReasonCode =
  | "persisted"
  | "not_persisted_after_reload"
  | "not_visible_in_fresh_session"
  | "server_reader_mismatch"
  | "deadline_exceeded"
  | "primary_login_failed"
  | "fresh_session_login_failed"
  | "page_unavailable"
  | "field_not_found"
  | "save_button_not_found"
  | "action_failed"
  | "server_reader_unavailable";

/** What a check saw in the field, without copying real user data into the report. */
export type Observation = "new" | "old" | "other" | "missing";

export interface Attempt {
  /** Milliseconds since the save click. */
  atMs: number;
  observed: Observation;
  httpStatus?: number | null;
}

export type CheckName = "reload" | "fresh-session" | "server-reader";
export type CheckResult = "pass" | "fail" | "inconclusive" | "skipped";

export interface CheckReport {
  name: CheckName;
  required: boolean;
  result: CheckResult;
  attempts: Attempt[];
  /** First time the new value was seen, in ms after the save click. */
  firstSeenAtMs: number | null;
  detail: string;
}

export interface StepReport {
  step: string;
  ok: boolean;
  /** Milliseconds since the run started. */
  atMs: number;
  durationMs: number;
  detail?: string;
}

export interface SaveProofReport {
  schemaVersion: string;
  tool: { name: "saveproof"; version: string };
  name: string | null;
  verdict: Verdict;
  reason: ReasonCode;
  summary: string;
  /** The app showed the expected confirmation but the value did not persist where required. */
  misleadingConfirmation: boolean;
  scope: "device" | "account";
  deadlineMs: number;
  pollIntervalMs: number;
  target: { kind: "demo"; scenario: string } | { kind: "url"; origin: string };
  page: string;
  driver: { requested: DriverChoice; used: DriverName; reason: string; detail: string };
  values: {
    /** Synthetic value typed by SaveProof. */
    written: string | null;
    /** Previous value. Shown for the built-in demo only; redacted for real apps. */
    previous: string | null;
    previousRedacted: boolean;
  };
  confirmation: {
    expected: string | null;
    shown: boolean | null;
    /** Milliseconds after the save click. */
    atMs: number | null;
  };
  /** Write requests (POST, PUT, PATCH, DELETE...) sent between the save click and the first check. */
  writes: WriteRequest[];
  steps: StepReport[];
  checks: CheckReport[];
  pageErrors: string[];
  warnings: string[];
  timings: { startedAt: string; totalMs: number };
}

/** Plain-text report for people. Stable enough to paste in an issue, not meant for parsing. */
export function formatHuman(report: SaveProofReport): string {
  const icon = report.verdict === "pass" ? "PASS" : report.verdict === "fail" ? "FAIL" : "INCONCLUSIVE";
  const lines: string[] = [];
  const title = report.name ?? (report.target.kind === "demo" ? `demo: ${report.target.scenario}` : report.page);
  lines.push(`${icon}  ${title}`);
  lines.push(`  ${report.summary}`);
  lines.push("");
  lines.push(`  scope: ${report.scope}   deadline: ${report.deadlineMs} ms   driver: ${report.driver.used}`);
  if (report.values.written !== null) {
    const prev = report.values.previousRedacted ? "(redacted)" : JSON.stringify(report.values.previous);
    lines.push(`  wrote: ${JSON.stringify(report.values.written)}   previous: ${prev}`);
  }
  if (report.confirmation.expected !== null) {
    const seen = report.confirmation.shown ? `shown after ${report.confirmation.atMs} ms` : "not shown";
    lines.push(`  confirmation "${report.confirmation.expected}": ${seen}`);
  }
  if (report.writes.length > 0) {
    const w = report.writes.map((x) => `${x.method} ${new URL(x.url).pathname} -> ${x.status ?? "no response"}`);
    lines.push(`  writes: ${w.join(", ")}`);
  } else if (report.values.written !== null) {
    lines.push("  writes: none (no request left the page)");
  }
  lines.push("");
  for (const check of report.checks) {
    const seq = check.attempts.map((a) => `${a.observed}@${a.atMs}ms`).join(" ");
    const mark = check.result.toUpperCase().padEnd(12);
    lines.push(`  ${mark} ${check.name.padEnd(14)} ${check.detail}`);
    if (seq.length > 0) lines.push(`               ${"".padEnd(14)} seen: ${seq}`);
  }
  for (const warning of report.warnings) lines.push(`  warning: ${warning}`);
  for (const err of report.pageErrors) lines.push(`  page error: ${err}`);
  lines.push(`  total: ${report.timings.totalMs} ms`);
  return lines.join("\n");
}
