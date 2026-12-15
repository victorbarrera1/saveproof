import { afterEach, describe, expect, it } from "vitest";
import { startDemoApp, type DemoApp } from "../../src/demo-app/server.js";
import { JsdomDriver, visibleText } from "../../src/drivers/jsdom.js";
import { driverContract } from "./driver-contract.js";

driverContract("jsdom", async () => new JsdomDriver());

describe("jsdom driver specifics", () => {
  let app: DemoApp | undefined;
  const driver = new JsdomDriver();
  afterEach(async () => {
    await driver.close();
    await app?.close();
    app = undefined;
  });

  it("explains invalid selectors and missing elements", async () => {
    app = await startDemoApp({ scenario: "correct" });
    const s = await driver.newSession({ navigationTimeoutMs: 5000, actionTimeoutMs: 2000 });
    await s.goto(`${app.url}/login`);
    await expect(s.fill("#nope", "x")).rejects.toThrow(/No element matches #nope/);
    await expect(s.exists("role=button[name='Save']")).rejects.toThrow(/CSS only/);
  });

  it("ignores script text when looking for visible text", async () => {
    const { JSDOM } = await import("jsdom");
    const dom = new JSDOM("<body><p>Shown</p><script>var x = 'Hidden1'</script><p hidden>Hidden2</p><p style='display:none'>Hidden3</p></body>");
    const text = visibleText(dom.window.document.body);
    expect(text).toContain("Shown");
    expect(text).not.toMatch(/Hidden/);
  });
});
