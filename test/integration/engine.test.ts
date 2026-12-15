import { afterEach, describe, expect, it } from "vitest";
import { parseConfig, type SaveProofConfigInput } from "../../src/config.js";
import { startDemoApp, type DemoApp } from "../../src/demo-app/server.js";
import { isChromiumInstalled } from "../../src/drivers/index.js";
import { verifySave } from "../../src/engine.js";

const demo = (scenario: string, extra: Partial<SaveProofConfigInput> = {}) =>
  parseConfig({
    version: 1,
    target: { demo: scenario },
    page: "/profile",
    field: "#display-name",
    saveButton: "#save",
    expectedMessage: "Saved",
    messageSelector: "#status",
    deadlineMs: 2500,
    pollIntervalMs: 100,
    ...extra,
  } as SaveProofConfigInput);

const run = (cfg: ReturnType<typeof parseConfig>) => verifySave(cfg, { driver: "jsdom" });

describe("acceptance criteria (jsdom driver)", () => {
  it("passes a correct save in device and account scope", async () => {
    const device = await run(demo("correct"));
    expect(device.verdict).toBe("pass");
    expect(device.reason).toBe("persisted");
    expect(device.confirmation.shown).toBe(true);
    expect(device.writes.map((w) => `${w.method} ${new URL(w.url).pathname} ${w.status}`)).toEqual(["POST /api/profile 200"]);
    const account = await run(demo("correct", { scope: "account" }));
    expect(account.verdict).toBe("pass");
    expect(account.checks.find((c) => c.name === "fresh-session")?.result).toBe("pass");
  });

  it("fails HTTP 200 with a false confirmation and the old value", async () => {
    const r = await run(demo("http200-logic-error", { scope: "account" }));
    expect(r.verdict).toBe("fail");
    expect(r.reason).toBe("not_persisted_after_reload");
    expect(r.misleadingConfirmation).toBe(true);
    expect(r.writes[0]?.status).toBe(200);
    const reload = r.checks.find((c) => c.name === "reload");
    expect(reload?.attempts.every((a) => a.observed === "old")).toBe(true);
    expect(r.values.previous).toBe("Ada Example");
    expect(r.summary).toMatch(/The app said "Saved", but the new value was gone/);
  });

  it("passes localStorage-only in device scope and fails it in account scope", async () => {
    const device = await run(demo("local-only"));
    expect(device.verdict).toBe("pass");
    expect(device.writes).toEqual([]);
    const account = await run(demo("local-only", { scope: "account" }));
    expect(account.verdict).toBe("fail");
    expect(account.reason).toBe("not_visible_in_fresh_session");
    expect(account.misleadingConfirmation).toBe(true);
    expect(account.checks.find((c) => c.name === "reload")?.result).toBe("pass");
    expect(account.checks.find((c) => c.name === "fresh-session")?.attempts.at(-1)?.observed).toBe("old");
  });

  it("passes a delayed write that lands inside the deadline and fails one that lands after it", async () => {
    const inTime = await run(demo("delayed-write", { target: { demo: "delayed-write", writeDelayMs: 600 }, scope: "account" }));
    expect(inTime.verdict).toBe("pass");
    const reload = inTime.checks.find((c) => c.name === "reload");
    expect(reload?.attempts[0]?.observed).toBe("old");
    expect(reload?.firstSeenAtMs ?? 0).toBeGreaterThanOrEqual(600);

    const late = await run(demo("delayed-write", { target: { demo: "delayed-write", writeDelayMs: 2000 }, deadlineMs: 400 }));
    expect(late.verdict).toBe("fail");
    expect(late.reason).toBe("not_persisted_after_reload");
  });

  it("is inconclusive when the second session cannot sign in", async () => {
    const r = await run(demo("invalid-session", { scope: "account" }));
    expect(r.verdict).toBe("inconclusive");
    expect(r.reason).toBe("fresh_session_login_failed");
    expect(r.checks.find((c) => c.name === "reload")?.result).toBe("pass");
    expect(r.steps.find((s) => s.step === "login:fresh-session")?.ok).toBe(false);
    const device = await run(demo("invalid-session"));
    expect(device.verdict).toBe("pass");
  });
});

describe("engine on a new case (external URL config)", () => {
  let app: DemoApp | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  const external = (baseUrl: string, extra: Partial<SaveProofConfigInput> = {}) =>
    parseConfig({
      version: 1,
      name: "Display name on a local app",
      target: { baseUrl },
      page: "/profile",
      field: "input[name=displayName]",
      saveButton: "button#save",
      expectedMessage: "Saved",
      scope: "account",
      deadlineMs: 1500,
      pollIntervalMs: 100,
      login: {
        path: "/login",
        steps: [
          { action: "fill", selector: "#email", value: "${env:SAVEPROOF_TEST_USER}" },
          { action: "fill", selector: "#password", value: "${env:SAVEPROOF_TEST_PASSWORD}" },
          { action: "click", selector: "#sign-in" },
        ],
        success: { text: "Signed in" },
      },
      serverReader: { path: "/api/profile", pointer: "/displayName" },
      ...extra,
    } as SaveProofConfigInput);

  process.env.SAVEPROOF_TEST_USER = "ada@example.test";
  process.env.SAVEPROOF_TEST_PASSWORD = "synthetic-password";

  it("passes with login from env, fresh session and server reader", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const r = await run(external(app.url));
    expect(r.verdict).toBe("pass");
    expect(r.target).toEqual({ kind: "url", origin: app.url });
    expect(r.values.previousRedacted).toBe(true);
    expect(r.values.previous).toBeNull();
    expect(r.checks.map((c) => `${c.name}:${c.result}`)).toEqual(["reload:pass", "fresh-session:pass", "server-reader:pass"]);
  });

  it("fails on the server reader when the value never reaches the server", async () => {
    app = await startDemoApp({ scenario: "local-only" });
    const r = await run(external(app.url, { scope: "device" }));
    expect(r.verdict).toBe("fail");
    expect(r.reason).toBe("server_reader_mismatch");
  });

  it("is inconclusive when the primary login fails", async () => {
    app = await startDemoApp({ scenario: "correct" });
    process.env.SAVEPROOF_TEST_PASSWORD = "wrong";
    try {
      const r = await run(external(app.url));
      expect(r.verdict).toBe("inconclusive");
      expect(r.reason).toBe("primary_login_failed");
      expect(r.values.written).toBeNull();
    } finally {
      process.env.SAVEPROOF_TEST_PASSWORD = "synthetic-password";
    }
  });

  it("is inconclusive when the field is missing", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const r = await run(external(app.url, { field: "#no-such-field" }));
    expect(r.verdict).toBe("inconclusive");
    expect(r.reason).toBe("field_not_found");
  });

  it("refuses jsdom fallback for an external URL when Chromium is missing", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const cfg = external(app.url);
    if (await isChromiumInstalled()) return; // nothing to prove where Chromium exists
    await expect(verifySave(cfg, { driver: "auto" })).rejects.toThrow(/Chromium is not installed/);
  });
});
