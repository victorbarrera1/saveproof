import { randomBytes } from "node:crypto";

/**
 * Builds a synthetic value that is unique for this run and different from the
 * value already in the field, so a stale page can never pass by accident.
 */
export function uniqueValue(prefix: string, previous: string | null, random: () => string = defaultRandom): string {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = `${prefix}${Date.now().toString(36)}-${random()}`;
    if (candidate !== previous) return candidate;
  }
  throw new Error("Could not build a value different from the previous one");
}

function defaultRandom(): string {
  return randomBytes(3).toString("hex");
}
