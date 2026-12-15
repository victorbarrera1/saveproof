import { PlaywrightDriver, isChromiumInstalled } from "../../src/drivers/playwright.js";
import { driverContract } from "./driver-contract.js";

// Runs only where Playwright's Chromium is installed (CI installs it).
// Elsewhere Vitest reports these tests as skipped, never as passed.
const chromium = await isChromiumInstalled();
driverContract("playwright", () => PlaywrightDriver.launch(), !chromium);
