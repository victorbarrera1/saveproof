import { describe, expect, it } from "vitest";
import { parseConfig, type SaveProofConfigInput } from "../../src/config.js";
import { isChromiumInstalled } from "../../src/drivers/index.js";
import { verifySave } from "../../src/engine.js";

// The acceptance criteria again, in real Chromium. CI installs it; elsewhere Vitest
// reports these as skipped, never as passed.
const chromium = await isChromiumInstalled();

const demo = (scenario: string, extra: Partial<SaveProofConfigInput> = {}) =>
  parseConfig({
    version: 1,
    target: { demo: scenario },
    page: "/profile",
    field: "#display-name",
    saveButton: "#save",
    expectedMessage: "Saved",
    messageSelector: "#status",
    scope: "account",
    deadlineMs: 2500,
    pollIntervalMs: 100,
    ...extra,
  } as SaveProofConfigInput);

const run = (cfg: ReturnType<typeof parseConfig>) => verifySave(cfg, { driver: "playwright" });

describe.skipIf(!chromium)("acceptance criteria (Playwright driver, Chromium)", () => {
  it("passes a correct save", async () => {
    const r = await run(demo("correct"));
    expect(r.verdict).toBe("pass");
    expect(r.driver.used).toBe("playwright");
  });

  it("fails HTTP 200 with a false confirmation", async () => {
    const r = await run(demo("http200-logic-error"));
    expect(r.verdict).toBe("fail");
    expect(r.reason).toBe("not_persisted_after_reload");
    expect(r.misleadingConfirmation).toBe(true);
    expect(r.writes.map((w) => `${w.method} ${new URL(w.url).pathname} ${w.status}`)).toEqual(["POST /api/profile 200"]);
  });

  it("passes localStorage-only for device and fails it for account", async () => {
    expect((await run(demo("local-only", { scope: "device" }))).verdict).toBe("pass");
    const account = await run(demo("local-only"));
    expect(account.verdict).toBe("fail");
    expect(account.reason).toBe("not_visible_in_fresh_session");
  });

  it("passes a delayed write inside the deadline", async () => {
    const r = await run(demo("delayed-write", { target: { demo: "delayed-write", writeDelayMs: 600 } }));
    expect(r.verdict).toBe("pass");
  });

  it("is inconclusive when the second session cannot sign in", async () => {
    const r = await run(demo("invalid-session"));
    expect(r.verdict).toBe("inconclusive");
    expect(r.reason).toBe("fresh_session_login_failed");
  });
});
