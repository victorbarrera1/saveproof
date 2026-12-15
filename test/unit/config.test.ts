import { describe, expect, it } from "vitest";
import { DEMO_LOGIN, envRefs, parseConfig, resolveEnv } from "../../src/config.js";
import { ConfigError } from "../../src/errors.js";

const base = {
  version: 1,
  target: { demo: "correct" },
  page: "/profile",
  field: "#display-name",
  saveButton: "#save",
};

describe("parseConfig", () => {
  it("applies defaults", () => {
    const cfg = parseConfig(base);
    expect(cfg.scope).toBe("device");
    expect(cfg.deadlineMs).toBe(5000);
    expect(cfg.pollIntervalMs).toBe(250);
    expect(cfg.valuePrefix).toBe("saveproof-");
    expect(cfg.timeouts).toEqual({ navigationMs: 15000, actionMs: 5000 });
  });

  it("adds the demo login for demo targets", () => {
    const cfg = parseConfig({ ...base, scope: "account" });
    expect(cfg.login).toEqual(DEMO_LOGIN);
  });

  it("requires a login for account scope on a real URL", () => {
    expect(() =>
      parseConfig({ ...base, target: { baseUrl: "http://127.0.0.1:3000" }, scope: "account" }),
    ).toThrow(/login: scope 'account' needs a login/);
  });

  it("rejects unknown keys and bad paths with a readable message", () => {
    try {
      parseConfig({ ...base, page: "profile", colour: "red" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toMatch(/page: must be an absolute path/);
      expect((err as Error).message).toMatch(/colour/);
    }
  });

  it("rejects non-http base URLs", () => {
    expect(() => parseConfig({ ...base, target: { baseUrl: "file:///etc/passwd" } })).toThrow(ConfigError);
  });

  it("rejects messageSelector without expectedMessage", () => {
    expect(() => parseConfig({ ...base, messageSelector: "#status" })).toThrow(/messageSelector/);
  });

  it("accepts a full external config", () => {
    const cfg = parseConfig({
      version: 1,
      name: "Profile name",
      target: { baseUrl: "https://staging.example.test" },
      page: "/settings/profile",
      field: "input[name=displayName]",
      saveButton: "role=button[name='Save']",
      expectedMessage: "Saved",
      scope: "account",
      deadlineMs: 10000,
      login: {
        path: "/login",
        steps: [
          { action: "fill", selector: "#email", value: "${env:APP_USER}" },
          { action: "click", selector: "#go" },
        ],
        success: { text: "Welcome" },
      },
      serverReader: { path: "/api/me", pointer: "/profile/displayName" },
    });
    expect(cfg.scope).toBe("account");
    expect(cfg.serverReader?.pointer).toBe("/profile/displayName");
  });

  it("requires login.success to say something", () => {
    expect(() =>
      parseConfig({ ...base, login: { path: "/login", steps: [{ action: "click", selector: "#x" }], success: {} } }),
    ).toThrow(/login.success/);
  });
});

describe("environment references", () => {
  it("lists and resolves ${env:NAME}", () => {
    expect(envRefs("${env:A}-${env:B_2}")).toEqual(["A", "B_2"]);
    expect(resolveEnv("u=${env:A}", { A: "ada" })).toBe("u=ada");
  });

  it("fails clearly when a variable is missing", () => {
    expect(() => resolveEnv("${env:NOPE_SAVEPROOF}", {})).toThrow(/NOPE_SAVEPROOF/);
  });
});
