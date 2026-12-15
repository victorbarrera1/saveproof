import { afterEach, describe, expect, it } from "vitest";
import { DEMO_USER, startDemoApp, type DemoApp } from "../../src/demo-app/server.js";

let app: DemoApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function login(base: string): Promise<{ status: number; cookie: string }> {
  const res = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: DEMO_USER.email, password: DEMO_USER.password }),
  });
  return { status: res.status, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

async function save(base: string, cookie: string, displayName: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${base}/api/profile`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ displayName }),
  });
  return { status: res.status, body: await res.json() };
}

describe("demo app", () => {
  it("listens on a free 127.0.0.1 port and protects the profile", async () => {
    app = await startDemoApp({ scenario: "correct" });
    expect(app.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const res = await fetch(`${app.url}/api/profile`);
    expect(res.status).toBe(401);
    const page = await fetch(`${app.url}/profile`);
    expect(page.status).toBe(401);
  });

  it("stores the value in the correct scenario", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const { cookie } = await login(app.url);
    expect(await save(app.url, cookie, "New name")).toEqual({ status: 200, body: { ok: true } });
    expect(app.storedDisplayName()).toBe("New name");
  });

  it("answers 200 with ok:false and keeps the old value in http200-logic-error", async () => {
    app = await startDemoApp({ scenario: "http200-logic-error" });
    const { cookie } = await login(app.url);
    const result = await save(app.url, cookie, "New name");
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: false, error: "stale_revision" });
    expect(app.storedDisplayName()).toBe(DEMO_USER.initialDisplayName);
  });

  it("applies the value only after the delay in delayed-write", async () => {
    app = await startDemoApp({ scenario: "delayed-write", writeDelayMs: 150 });
    const { cookie } = await login(app.url);
    expect((await save(app.url, cookie, "Later")).status).toBe(202);
    expect(app.storedDisplayName()).toBe(DEMO_USER.initialDisplayName);
    await new Promise((r) => setTimeout(r, 300));
    expect(app.storedDisplayName()).toBe("Later");
  });

  it("rejects the second sign-in in invalid-session", async () => {
    app = await startDemoApp({ scenario: "invalid-session" });
    expect((await login(app.url)).status).toBe(200);
    expect((await login(app.url)).status).toBe(401);
    expect(app.loginAttempts()).toEqual({ ok: 1, rejected: 1 });
  });

  it("escapes the stored value in the page", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const { cookie } = await login(app.url);
    await save(app.url, cookie, `"><script>alert(1)</script>`);
    const html = await (await fetch(`${app.url}/profile`, { headers: { cookie } })).text();
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&quot;&gt;&lt;script&gt;");
  });
});
