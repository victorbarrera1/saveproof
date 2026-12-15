import { afterEach, describe, expect, it } from "vitest";
import { startDemoApp, type DemoApp } from "../../src/demo-app/server.js";
import type { BrowserDriver, PageSession } from "../../src/drivers/types.js";

const opts = { navigationTimeoutMs: 5000, actionTimeoutMs: 2000 };

export async function signIn(s: PageSession, base: string): Promise<boolean> {
  await s.goto(`${base}/login`);
  await s.fill("#email", "ada@example.test");
  await s.fill("#password", "synthetic-password");
  await s.click("#sign-in");
  return s.waitForSelector("#login-status[data-state='ok']", 2000);
}

/** Behaviour every driver must share. Run once per driver. */
export function driverContract(label: string, makeDriver: () => Promise<BrowserDriver>, skip = false): void {
describe.skipIf(skip)(`${label} driver contract`, () => {
  let app: DemoApp | undefined;
  let driver: BrowserDriver | undefined;
  const open = async (): Promise<PageSession> => {
    driver ??= await makeDriver();
    return driver.newSession(opts);
  };
  afterEach(async () => {
    await driver?.close();
    driver = undefined;
    await app?.close();
    app = undefined;
  });

  it("signs in, saves through fetch and records the write", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const s = await open();
    expect(await signIn(s, app.url)).toBe(true);
    expect((await s.goto(`${app.url}/profile`)).status).toBe(200);
    expect(await s.inputValue("#display-name")).toBe("Ada Example");
    await s.fill("#display-name", "Grace");
    await s.click("#save");
    expect(await s.waitForText("Saved", 2000, "#status")).toBe(true);
    expect(app.storedDisplayName()).toBe("Grace");
    const writes = s.writes();
    expect(writes).toContainEqual({ method: "POST", url: `${app.url}/api/profile`, status: 200 });
    expect(writes.every((w) => !w.url.includes("?"))).toBe(true);
    const api = await s.fetchJson(`${app.url}/api/profile`);
    expect(api).toEqual({ status: 200, body: { displayName: "Grace" } });
    expect(s.pageErrors()).toEqual([]);
  });

  it("keeps localStorage across reloads but not across sessions", async () => {
    app = await startDemoApp({ scenario: "local-only" });
    const a = await open();
    expect(await signIn(a, app.url)).toBe(true);
    await a.goto(`${app.url}/profile`);
    await a.fill("#display-name", "Only here");
    await a.click("#save");
    expect(await a.waitForText("Saved", 1000)).toBe(true);
    await a.reload();
    expect(await a.inputValue("#display-name")).toBe("Only here");

    const b = await open();
    expect(await signIn(b, app.url)).toBe(true);
    await b.goto(`${app.url}/profile`);
    expect(await b.inputValue("#display-name")).toBe("Ada Example");
  });

  it("does not share cookies between sessions", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const a = await open();
    expect(await signIn(a, app.url)).toBe(true);
    const b = await open();
    expect((await b.goto(`${app.url}/profile`)).status).toBe(401);
    expect(await b.exists("#display-name")).toBe(false);
    expect(await b.inputValue("#display-name")).toBeNull();
  });

  it("reports a rejected sign-in and times out waits", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const s = await open();
    await s.goto(`${app.url}/login`);
    await s.fill("#email", "ada@example.test");
    await s.fill("#password", "wrong");
    await s.click("#sign-in");
    expect(await s.waitForSelector("#login-status[data-state='error']", 2000)).toBe(true);
    expect(await s.waitForText("Signed in", 100)).toBe(false);
  });

});
}
