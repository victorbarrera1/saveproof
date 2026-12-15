import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import { DEMO_APP_DEFAULT_PORT, emitPlaywrightTest, valueExpression } from "../../src/emit.js";

const tmp = join(process.cwd(), "test", ".emit-tmp");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const demoAccount = parseConfig({
  version: 1,
  name: "Profile display name",
  target: { demo: "local-only" },
  page: "/profile",
  field: "#display-name",
  saveButton: "#save",
  expectedMessage: "Saved",
  messageSelector: "#status",
  scope: "account",
  deadlineMs: 2000,
});

const externalWithReader = parseConfig({
  version: 1,
  target: { baseUrl: "https://app.example.test" },
  page: "/settings",
  field: "input[name=nickname]",
  saveButton: "button[type=submit]",
  scope: "account",
  login: {
    path: "/login",
    steps: [
      { action: "fill", selector: "#user", value: "${env:APP_USER}" },
      { action: "fill", selector: "#pass", value: "${env:APP_PASSWORD}" },
      { action: "click", selector: "#go" },
    ],
    success: { text: "Welcome" },
  },
  serverReader: { path: "/api/me", pointer: "/profile/nickname" },
});

describe("valueExpression", () => {
  it("keeps plain strings as literals", () => {
    expect(valueExpression("plain")).toBe('"plain"');
  });
  it("turns ${env:NAME} into process.env reads", () => {
    expect(valueExpression("${env:A}")).toBe('(process.env.A ?? "")');
    expect(valueExpression("x-${env:B}-y")).toBe('"x-" + (process.env.B ?? "") + "-y"');
  });
});

describe("emitPlaywrightTest", () => {
  it("emits reload and clean-session checks for account scope", () => {
    const code = emitPlaywrightTest(demoAccount);
    expect(code).toContain(`http://127.0.0.1:${DEMO_APP_DEFAULT_PORT}`);
    expect(code).toContain("demo-app --scenario local-only");
    expect(code).toContain("await page.reload();");
    expect(code).toContain("const second = await browser.newContext();");
    expect(code).toContain('toContainText("Saved")');
  });

  it("does not check a second session for device scope", () => {
    const code = emitPlaywrightTest({ ...demoAccount, scope: "device" });
    expect(code).not.toContain("browser.newContext();\n  const fresh");
    expect(code).not.toContain("const second");
  });

  it("never copies environment secrets into the file", () => {
    const code = emitPlaywrightTest(externalWithReader);
    expect(code).toContain("process.env.APP_PASSWORD");
    expect(code).not.toContain("${env:");
    expect(code).toContain('readPointer(await res.json(), "/profile/nickname")');
    expect(code).toContain('process.env.SAVEPROOF_BASE_URL ?? "https://app.example.test"');
  });

  it("produces files that type-check against @playwright/test", () => {
    mkdirSync(tmp, { recursive: true });
    const files = [
      ["account.spec.ts", emitPlaywrightTest(demoAccount)],
      ["device.spec.ts", emitPlaywrightTest({ ...demoAccount, scope: "device" })],
      ["reader.spec.ts", emitPlaywrightTest(externalWithReader)],
      ["device-reader.spec.ts", emitPlaywrightTest({ ...externalWithReader, scope: "device" })],
    ] as const;
    for (const [name, code] of files) writeFileSync(join(tmp, name), code);
    const tsc = join(process.cwd(), "node_modules", "typescript", "bin", "tsc");
    const args = [
      tsc, "--noEmit", "--strict", "--target", "ES2022", "--module", "NodeNext",
      "--moduleResolution", "NodeNext", "--types", "node", "--skipLibCheck",
      ...files.map(([name]) => join(tmp, name)),
    ];
    expect(() => execFileSync(process.execPath, args, { stdio: "pipe" })).not.toThrow();
  }, 60_000);
});
