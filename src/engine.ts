import { performance } from "node:perf_hooks";
import { resolveEnv, type LoginConfig, type SaveProofConfig } from "./config.js";
import { startDemoApp, type DemoApp } from "./demo-app/server.js";
import { createDriver, selectDriver, type DriverChoice } from "./drivers/index.js";
import type { BrowserDriver, PageSession } from "./drivers/types.js";
import { readPointer } from "./pointer.js";
import type {
  Attempt,
  CheckName,
  CheckReport,
  Observation,
  ReasonCode,
  SaveProofReport,
  StepReport,
  Verdict,
} from "./report.js";
import { uniqueValue } from "./value.js";
import { REPORT_SCHEMA_VERSION, VERSION } from "./version.js";

export interface VerifyOptions {
  driver?: DriverChoice;
  /** Progress lines. The CLI sends them to stderr; nothing is ever written to stdout here. */
  log?: (line: string) => void;
  /** Overrides for quick experiments, applied on top of the config. */
  overrides?: Partial<Pick<SaveProofConfig, "scope" | "deadlineMs" | "pollIntervalMs">>;
}

class Inconclusive extends Error {
  constructor(
    readonly reason: ReasonCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Runs one save check:
 * 1. sign in (if configured) in a clean session, open the page, read the old value;
 * 2. type a unique synthetic value, press save, wait for the confirmation;
 * 3. reload until the value shows or the deadline passes;
 * 4. for account scope, sign in again from a second clean session (no copied
 *    cookies or storage) and look again;
 * 5. optionally read the value back from a JSON endpoint.
 */
export async function verifySave(input: SaveProofConfig, options: VerifyOptions = {}): Promise<SaveProofReport> {
  const cfg: SaveProofConfig = { ...input, ...options.overrides };
  const log = options.log ?? (() => undefined);
  const t0 = performance.now();
  const startedAt = new Date().toISOString();
  const now = (): number => Math.round(performance.now() - t0);
  const isDemo = "demo" in cfg.target;

  // Fail fast on missing ${env:NAME} variables, before a browser starts.
  for (const s of cfg.login?.steps ?? []) if (s.action === "fill") resolveEnv(s.value);

  const selection = await selectDriver(options.driver ?? "auto", isDemo);
  log(`driver: ${selection.used} (${selection.reason})`);

  const steps: StepReport[] = [];
  const warnings: string[] = [];
  const checks: CheckReport[] = [];
  const sessionOpts = { navigationTimeoutMs: cfg.timeouts.navigationMs, actionTimeoutMs: cfg.timeouts.actionMs };

  let demo: DemoApp | null = null;
  let driver: BrowserDriver | null = null;
  const sessions: PageSession[] = [];

  const report: SaveProofReport = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: { name: "saveproof", version: VERSION },
    name: cfg.name ?? null,
    verdict: "inconclusive",
    reason: "page_unavailable",
    summary: "",
    misleadingConfirmation: false,
    scope: cfg.scope,
    deadlineMs: cfg.deadlineMs,
    pollIntervalMs: cfg.pollIntervalMs,
    target: "demo" in cfg.target ? { kind: "demo", scenario: cfg.target.demo } : { kind: "url", origin: new URL(cfg.target.baseUrl).origin },
    page: cfg.page,
    driver: { ...selection, detail: "" },
    values: { written: null, previous: null, previousRedacted: !isDemo },
    confirmation: { expected: cfg.expectedMessage ?? null, shown: null, atMs: null },
    writes: [],
    steps,
    checks,
    pageErrors: [],
    warnings,
    timings: { startedAt, totalMs: 0 },
  };

  async function step<T>(name: string, fn: () => Promise<T>, detail?: (v: T) => string): Promise<T> {
    const at = now();
    try {
      const value = await fn();
      steps.push({ step: name, ok: true, atMs: at, durationMs: now() - at, ...(detail ? { detail: detail(value) } : {}) });
      log(`ok   ${name}`);
      return value;
    } catch (err) {
      steps.push({ step: name, ok: false, atMs: at, durationMs: now() - at, detail: shortError(err) });
      log(`fail ${name}: ${shortError(err)}`);
      throw err;
    }
  }

  try {
    if ("demo" in cfg.target) {
      const target = cfg.target;
      demo = await step("start-demo-app", () =>
        startDemoApp({ scenario: target.demo, ...(target.writeDelayMs !== undefined ? { writeDelayMs: target.writeDelayMs } : {}) }),
      (app) => `scenario ${app.scenario} on ${app.url}`);
    }
    const baseUrl = demo !== null ? demo.url : (cfg.target as { baseUrl: string }).baseUrl;
    const pageUrl = new URL(cfg.page, baseUrl).toString();

    driver = await step("launch-driver", () => createDriver(selection.used), (d) => d.detail);
    report.driver.detail = driver.detail;

    // ---- primary session --------------------------------------------------
    const primary = await driver.newSession(sessionOpts);
    sessions.push(primary);
    if (cfg.login !== undefined) {
      const failure = await login(primary, cfg.login, baseUrl, cfg, "login:primary", step);
      if (failure !== null) {
        throw new Inconclusive("primary_login_failed", `Could not sign in with the configured login (${failure}), so nothing was tested.`);
      }
    }

    await openPage(primary, pageUrl, "open-page", step);
    const previous = await step("read-previous-value", async () => {
      if (!(await primary.exists(cfg.field))) throw new Inconclusive("field_not_found", `The field ${cfg.field} is not on ${cfg.page}.`);
      return primary.inputValue(cfg.field);
    });
    if (!(await primary.exists(cfg.saveButton))) {
      throw new Inconclusive("save_button_not_found", `The save control ${cfg.saveButton} is not on ${cfg.page}.`);
    }
    const written = uniqueValue(cfg.valuePrefix, previous);
    report.values.written = written;
    report.values.previous = isDemo ? previous : null;

    const writesBefore = primary.writes().length;
    await step("fill-field", () => primary.fill(cfg.field, written));
    const clickAt = performance.now();
    const since = (): number => Math.round(performance.now() - clickAt);
    const deadlineAt = clickAt + cfg.deadlineMs;
    await step("click-save", () => primary.click(cfg.saveButton));

    if (cfg.expectedMessage !== undefined) {
      const expected = cfg.expectedMessage;
      const shown = await step(
        "wait-confirmation",
        () => primary.waitForText(expected, Math.max(cfg.timeouts.actionMs, cfg.deadlineMs), cfg.messageSelector),
        (s) => (s ? `"${expected}" shown` : `"${expected}" not shown`),
      );
      report.confirmation.shown = shown;
      report.confirmation.atMs = shown ? since() : null;
      if (!shown) warnings.push(`The expected confirmation "${expected}" did not appear.`);
    } else {
      // Give in-flight requests a moment to leave the page before the first reload.
      await sleep(Math.min(250, cfg.pollIntervalMs));
    }
    report.writes = primary.writes().slice(writesBefore);

    const classify = (value: string | null): Observation =>
      value === null ? "missing" : value === written ? "new" : value === previous ? "old" : "other";

    // ---- check 1: reload in the same session --------------------------------
    checks.push(
      await pollCheck("reload", true, deadlineAt, since, cfg.pollIntervalMs, async () => {
        await primary.reload();
        return { observed: classify(await primary.inputValue(cfg.field)) };
      }, log),
    );

    // ---- check 2: a second clean session for the same account ----------------
    let readerSession: PageSession = primary;
    if (cfg.scope === "account") {
      const fresh = await driver.newSession(sessionOpts);
      sessions.push(fresh);
      readerSession = fresh;
      const failure = cfg.login === undefined ? null : await login(fresh, cfg.login, baseUrl, cfg, "login:fresh-session", step);
      if (failure !== null) {
        checks.push({
          name: "fresh-session",
          required: true,
          result: "inconclusive",
          attempts: [],
          firstSeenAtMs: null,
          detail: `A clean browser could not sign in to the same account (${failure}), so the account-wide check could not run.`,
        });
      } else {
        checks.push(
          await pollCheck("fresh-session", true, deadlineAt, since, cfg.pollIntervalMs, async () => {
            const res = await fresh.goto(pageUrl);
            if (!(await fresh.exists(cfg.field))) return { observed: "missing", httpStatus: res.status };
            return { observed: classify(await fresh.inputValue(cfg.field)), httpStatus: res.status };
          }, log),
        );
      }
    } else {
      checks.push({
        name: "fresh-session",
        required: false,
        result: "skipped",
        attempts: [],
        firstSeenAtMs: null,
        detail: "Scope is device: a second browser is not required to see the value.",
      });
    }

    // ---- check 3: server reader ---------------------------------------------
    if (cfg.serverReader !== undefined) {
      const reader = cfg.serverReader;
      const readerUrl = new URL(reader.path, baseUrl).toString();
      const freshFailed = checks.some((c) => c.name === "fresh-session" && c.result === "inconclusive");
      if (freshFailed) {
        checks.push({ name: "server-reader", required: true, result: "inconclusive", attempts: [], firstSeenAtMs: null, detail: "Skipped: no signed-in clean session to read with." });
      } else {
        checks.push(
          await pollCheck("server-reader", true, deadlineAt, since, cfg.pollIntervalMs, async () => {
            const res = await readerSession.fetchJson(readerUrl);
            if (res.status !== 200) return { observed: "missing", httpStatus: res.status, unavailable: true };
            const found = readPointer(res.body, reader.pointer);
            const value = found.found && typeof found.value === "string" ? found.value : found.found ? JSON.stringify(found.value) : null;
            return { observed: classify(value), httpStatus: res.status };
          }, log),
        );
      }
    }

    decide(report);
  } catch (err) {
    if (err instanceof Inconclusive) {
      report.verdict = "inconclusive";
      report.reason = err.reason;
      report.summary = err.message;
    } else if (isEnvironmentLike(err)) {
      throw err;
    } else {
      report.verdict = "inconclusive";
      const lastStep = steps.at(-1);
      report.reason = lastStep?.step === "open-page" || lastStep?.step === "start-demo-app" ? "page_unavailable" : "action_failed";
      report.summary = `The run stopped at "${lastStep?.step ?? "setup"}": ${shortError(err)}`;
    }
  } finally {
    for (const s of sessions) report.pageErrors.push(...s.pageErrors());
    report.pageErrors = [...new Set(report.pageErrors)].slice(0, 20);
    await Promise.allSettled(sessions.map((s) => s.close()));
    if (driver !== null) await driver.close().catch(() => undefined);
    if (demo !== null) await demo.close().catch(() => undefined);
    report.timings.totalMs = now();
  }
  return report;
}

type StepFn = <T>(name: string, fn: () => Promise<T>, detail?: (v: T) => string) => Promise<T>;

async function openPage(session: PageSession, url: string, name: string, step: StepFn): Promise<void> {
  const res = await step(name, () => session.goto(url), (r) => `HTTP ${r.status ?? "?"}`);
  if (res.status !== null && res.status >= 400) {
    throw new Inconclusive("page_unavailable", `The page answered HTTP ${res.status}. Is the session signed in?`);
  }
}

async function login(
  session: PageSession,
  loginCfg: LoginConfig,
  baseUrl: string,
  cfg: SaveProofConfig,
  name: string,
  step: StepFn,
): Promise<string | null> {
  try {
    await step(name, async () => {
      await session.goto(new URL(loginCfg.path, baseUrl).toString());
      for (const s of loginCfg.steps) {
        if (s.action === "fill") await session.fill(s.selector, resolveEnv(s.value));
        else await session.click(s.selector);
      }
      const wait = cfg.timeouts.actionMs;
      if (loginCfg.success.selector !== undefined && !(await session.waitForSelector(loginCfg.success.selector, wait))) {
        throw new Error(`sign-in did not reach ${loginCfg.success.selector}`);
      }
      if (loginCfg.success.text !== undefined && !(await session.waitForText(loginCfg.success.text, wait))) {
        throw new Error(`sign-in did not show "${loginCfg.success.text}"`);
      }
    });
    return null;
  } catch (err) {
    if (isEnvironmentLike(err) || (err as Error).name === "ConfigError") throw err;
    return shortError(err);
  }
}

async function pollCheck(
  name: CheckName,
  required: boolean,
  deadlineAt: number,
  since: () => number,
  pollIntervalMs: number,
  attempt: () => Promise<{ observed: Observation; httpStatus?: number | null; unavailable?: boolean }>,
  log: (line: string) => void,
): Promise<CheckReport> {
  const attempts: Attempt[] = [];
  let unavailable = false;
  for (;;) {
    let observed: Observation;
    let httpStatus: number | null | undefined;
    try {
      const r = await attempt();
      observed = r.observed;
      httpStatus = r.httpStatus;
      unavailable = r.unavailable === true;
    } catch (err) {
      observed = "missing";
      log(`${name}: attempt failed: ${shortError(err)}`);
    }
    const a: Attempt = { atMs: since(), observed };
    if (httpStatus !== undefined) a.httpStatus = httpStatus;
    attempts.push(a);
    log(`${name}: saw ${observed} at ${a.atMs} ms`);
    if (observed === "new") {
      return { name, required, result: "pass", attempts, firstSeenAtMs: a.atMs, detail: `New value seen ${a.atMs} ms after saving.` };
    }
    const remaining = deadlineAt - performance.now();
    if (remaining <= 0) break;
    await sleep(Math.min(pollIntervalMs, remaining));
  }
  const last = attempts.at(-1)?.observed ?? "missing";
  if (unavailable) {
    return { name, required, result: "inconclusive", attempts, firstSeenAtMs: null, detail: `The reader did not answer 200 (last status ${attempts.at(-1)?.httpStatus ?? "?"}).` };
  }
  const what =
    last === "old" ? "still shows the previous value" : last === "missing" ? "could not read the field" : "shows a different value";
  const result = last === "missing" && name !== "server-reader" ? "inconclusive" : "fail";
  return { name, required, result, attempts, firstSeenAtMs: null, detail: `After the deadline it ${what} (${attempts.length} attempt${attempts.length === 1 ? "" : "s"}).` };
}

/** Turns the checks into one verdict, a reason code and a sentence. */
export function decide(report: SaveProofReport): void {
  const required = report.checks.filter((c) => c.required);
  const failed = required.find((c) => c.result === "fail");
  const inconclusive = required.find((c) => c.result === "inconclusive");
  const said = report.confirmation.shown === true ? `The app said "${report.confirmation.expected}", but ` : "";
  let verdict: Verdict;
  let reason: ReasonCode;
  let summary: string;

  if (failed !== undefined) {
    verdict = "fail";
    const reloadPassed = report.checks.some((c) => c.name === "reload" && c.result === "pass");
    if (failed.name === "reload") {
      const late = failed.attempts.every((a) => a.observed !== "new");
      reason = "not_persisted_after_reload";
      summary = `${said}${said ? "the" : "The"} new value was gone after reloading the page${late ? ` (waited ${report.deadlineMs} ms)` : ""}.`;
    } else if (failed.name === "fresh-session") {
      reason = reloadPassed ? "not_visible_in_fresh_session" : "deadline_exceeded";
      summary = `${said}${said ? "a" : "A"} clean browser signed in to the same account still sees the old value. The change only lives on this device.`;
    } else {
      reason = "server_reader_mismatch";
      summary = `${said}${said ? "the" : "The"} server endpoint does not return the new value.`;
    }
    report.misleadingConfirmation = report.confirmation.shown === true;
  } else if (inconclusive !== undefined) {
    verdict = "inconclusive";
    if (inconclusive.name === "fresh-session" && inconclusive.attempts.length === 0) {
      reason = "fresh_session_login_failed";
      summary = "The value survived a reload, but a clean browser could not sign in to the same account, so the account-wide check is inconclusive.";
    } else if (inconclusive.name === "server-reader") {
      reason = "server_reader_unavailable";
      summary = "The server reader could not be read, so the result is inconclusive.";
    } else {
      reason = "field_not_found";
      summary = `The ${inconclusive.name} check could not find the field, so the result is inconclusive.`;
    }
  } else {
    verdict = "pass";
    reason = "persisted";
    const slowest = Math.max(...required.map((c) => c.firstSeenAtMs ?? 0));
    const where = report.scope === "account" ? "after a reload and in a clean signed-in browser" : "after a reload";
    summary = `The new value was still there ${where} (visible ${slowest} ms after saving).`;
  }
  report.verdict = verdict;
  report.reason = reason;
  report.summary = summary;
}

function isEnvironmentLike(err: unknown): boolean {
  return err instanceof Error && (err.name === "EnvironmentError" || err.name === "ConfigError");
}

function shortError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.split("\n")[0]?.slice(0, 300) ?? "unknown error";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
