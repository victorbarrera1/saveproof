import { describe, expect, it } from "vitest";
import { readPointer } from "../../src/pointer.js";
import { uniqueValue } from "../../src/value.js";

describe("readPointer", () => {
  const doc = { a: { "b/c": [10, { "d~e": "x" }] } };
  it("follows objects, arrays and escapes", () => {
    expect(readPointer(doc, "/a/b~1c/1/d~0e")).toEqual({ found: true, value: "x" });
    expect(readPointer(doc, "/a/b~1c/0")).toEqual({ found: true, value: 10 });
    expect(readPointer(doc, "")).toEqual({ found: true, value: doc });
  });
  it("reports missing paths", () => {
    expect(readPointer(doc, "/a/zzz").found).toBe(false);
    expect(readPointer(doc, "/a/b~1c/9").found).toBe(false);
    expect(readPointer(doc, "/a/b~1c/01").found).toBe(false);
    expect(readPointer(doc, "a").found).toBe(false);
  });
});

describe("uniqueValue", () => {
  it("uses the prefix and differs from the previous value", () => {
    const v = uniqueValue("sp-", null);
    expect(v.startsWith("sp-")).toBe(true);
    expect(uniqueValue("sp-", v)).not.toBe(v);
  });
  it("retries when the random part collides with the previous value", () => {
    let calls = 0;
    const fixed = () => (calls++ === 0 ? "same" : "other");
    const first = `p${Date.now().toString(36)}-same`;
    const v = uniqueValue("p", first, fixed);
    expect(v).not.toBe(first);
  });
});
