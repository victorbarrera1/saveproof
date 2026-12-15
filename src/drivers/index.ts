import { ConfigError, EnvironmentError } from "../errors.js";
import { JsdomDriver } from "./jsdom.js";
import { PlaywrightDriver, isChromiumInstalled } from "./playwright.js";
import type { BrowserDriver, DriverName } from "./types.js";

export type DriverChoice = DriverName | "auto";
export const DRIVER_CHOICES: readonly DriverChoice[] = ["auto", "playwright", "jsdom"];

export interface DriverSelection {
  requested: DriverChoice;
  used: DriverName;
  reason: string;
}

/**
 * Picks the driver for a run.
 *
 * - playwright: always Chromium; fails with an environment error if it is missing.
 * - jsdom: no browser, page scripts run in this process; allowed for the built-in
 *   demo and for apps the user explicitly opts in to.
 * - auto: Chromium when installed. Without Chromium it falls back to jsdom only
 *   for the built-in demo app, never for an external URL.
 */
export async function selectDriver(requested: DriverChoice, isBuiltInDemo: boolean): Promise<DriverSelection> {
  if (!DRIVER_CHOICES.includes(requested)) {
    throw new ConfigError(`Unknown driver "${String(requested)}". Use one of: ${DRIVER_CHOICES.join(", ")}`);
  }
  if (requested === "playwright") return { requested, used: "playwright", reason: "requested" };
  if (requested === "jsdom") return { requested, used: "jsdom", reason: "requested" };
  if (await isChromiumInstalled()) return { requested, used: "playwright", reason: "Chromium is installed" };
  if (isBuiltInDemo) {
    return { requested, used: "jsdom", reason: "Chromium is not installed; jsdom is used for the built-in demo app" };
  }
  throw new EnvironmentError(
    "Chromium is not installed. Run `npx playwright install chromium`, or pass --driver jsdom for a trusted local app.",
  );
}

export async function createDriver(name: DriverName): Promise<BrowserDriver> {
  return name === "playwright" ? PlaywrightDriver.launch() : new JsdomDriver();
}

export { isChromiumInstalled };
export type { BrowserDriver, DriverName, PageSession, WriteRequest } from "./types.js";
