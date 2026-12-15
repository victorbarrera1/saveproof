import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const demo = join(process.cwd(), "dist", "demo.js");

describe("npm run demo", () => {
  it.skipIf(!existsSync(demo))("catches both false confirmations, passes the fix and exits 0", () => {
    const res = spawnSync(process.execPath, [demo, "--driver", "jsdom"], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stdout.match(/detector right/g)).toHaveLength(3);
    expect(res.stdout).toContain("Demo OK");
  });

  it.skipIf(!existsSync(demo))("rejects an unknown driver with exit code 3", () => {
    const res = spawnSync(process.execPath, [demo, "--driver", "firefox"], { encoding: "utf8" });
    expect(res.status).toBe(3);
  });
});
