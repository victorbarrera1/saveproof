import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "../../src/cli.js";
import { configJsonSchema } from "../../src/config.js";
import { EXIT } from "../../src/errors.js";

const root = process.cwd();
const work = mkdtempSync(join(tmpdir(), "saveproof-cli-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

async function cli(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, { stdout: (t) => (out += t), stderr: (t) => (err += t), cwd: root });
  return { code, out, err };
}

describe("saveproof CLI", () => {
  it("prints help and version", async () => {
    const help = await cli("--help");
    expect(help.code).toBe(EXIT.PASS);
    expect(help.out).toContain("saveproof verify --config <file>");
    const none = await cli();
    expect(none.code).toBe(EXIT.USAGE);
    const version = await cli("--version");
    expect(version.out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("returns usage errors with exit code 3", async () => {
    expect((await cli("nope")).code).toBe(EXIT.USAGE);
    expect((await cli("verify")).code).toBe(EXIT.USAGE);
    expect((await cli("verify", "-c", "examples/profile.json", "--format", "xml")).code).toBe(EXIT.USAGE);
    expect((await cli("verify", "-c", "examples/profile.json", "--bogus")).code).toBe(EXIT.USAGE);
    const missing = await cli("verify", "-c", "does-not-exist.json");
    expect(missing.code).toBe(EXIT.USAGE);
    expect(missing.err).toContain("Cannot read config file");
  });

  it("fails the misleading save, writes JSON only to stdout and emits a test", async () => {
    const spec = join(work, "regression.spec.ts");
    const report = join(work, "report.json");
    const r = await cli(
      "verify", "-c", "examples/profile.json", "--driver", "jsdom", "--format", "json",
      "--deadline", "800", "--out", report, "--emit-test-file", spec,
    );
    expect(r.code).toBe(EXIT.FAIL);
    const json = JSON.parse(r.out) as { verdict: string; reason: string; schemaVersion: string; deadlineMs: number };
    expect(json.verdict).toBe("fail");
    expect(json.reason).toBe("not_persisted_after_reload");
    expect(json.schemaVersion).toBe("1.0");
    expect(json.deadlineMs).toBe(800);
    expect(r.err).toContain("saveproof: driver: jsdom");
    expect(JSON.parse(readFileSync(report, "utf8"))).toEqual(json);
    expect(readFileSync(spec, "utf8")).toContain("expected to FAIL until the save is fixed");
  });

  it("passes the fixed save and honours --scope", async () => {
    const fixed = await cli("verify", "-c", "examples/profile-fixed.json", "--driver", "jsdom");
    expect(fixed.code).toBe(EXIT.PASS);
    expect(fixed.out).toMatch(/^PASS /);
    const device = await cli("verify", "-c", "examples/local-only-account.json", "--driver", "jsdom", "--scope", "device");
    expect(device.code).toBe(EXIT.PASS);
  });

  it("reports inconclusive with exit code 2", async () => {
    const r = await cli("verify", "-c", "examples/invalid-session.json", "--driver", "jsdom");
    expect(r.code).toBe(EXIT.INCONCLUSIVE);
  });

  it("prints the same JSON Schema that is committed in schema/", async () => {
    const r = await cli("schema");
    expect(JSON.parse(r.out)).toEqual(configJsonSchema());
    expect(JSON.parse(readFileSync(join(root, "schema", "saveproof.config.schema.json"), "utf8"))).toEqual(configJsonSchema());
  });

  it.skipIf(!existsSync(join(root, "dist", "cli.js")))("runs as a real process from dist/", () => {
    const res = spawnSync(process.execPath, [join(root, "dist", "cli.js"), "verify", "-c", "examples/local-only-account.json", "--driver", "jsdom", "--deadline", "600"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(res.status).toBe(EXIT.FAIL);
    expect(res.stdout).toContain("FAIL");
    expect(res.stdout).toContain("only lives on this device");
    expect(res.stderr).toContain("saveproof:");
  });
});
