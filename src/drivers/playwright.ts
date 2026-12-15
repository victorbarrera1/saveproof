import { existsSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "playwright";
import { EnvironmentError } from "../errors.js";
import type { BrowserDriver, PageSession, SessionOptions, WriteRequest } from "./types.js";
import { READ_METHODS, redactUrl } from "./types.js";

const INSTALL_HINT =
  "Install it once with `npx playwright install chromium` (add `--with-deps` on a fresh Linux machine).";

/** True when Playwright's Chromium build is installed on this machine. */
export async function isChromiumInstalled(): Promise<boolean> {
  try {
    const { chromium } = await import("playwright");
    const path = chromium.executablePath();
    return path.length > 0 && existsSync(path);
  } catch {
    return false;
  }
}

/** Real browser driver: headless Chromium through Playwright. Each session is a fresh browser context. */
export class PlaywrightDriver implements BrowserDriver {
  readonly name = "playwright" as const;
  private constructor(
    private readonly browser: Browser,
    readonly detail: string,
  ) {}

  static async launch(): Promise<PlaywrightDriver> {
    const { chromium } = await import("playwright");
    if (!(await isChromiumInstalled())) {
      throw new EnvironmentError(`Playwright's Chromium is not installed. ${INSTALL_HINT}`);
    }
    let browser: Browser;
    try {
      browser = await chromium.launch({ headless: true });
    } catch (err) {
      throw new EnvironmentError(`Could not start Chromium: ${(err as Error).message.split("\n")[0]}. ${INSTALL_HINT}`);
    }
    return new PlaywrightDriver(browser, `chromium ${browser.version()} via playwright`);
  }

  async newSession(options: SessionOptions): Promise<PageSession> {
    // A new context has no cookies and no storage: a clean browser profile.
    const context = await this.browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(options.actionTimeoutMs);
    page.setDefaultNavigationTimeout(options.navigationTimeoutMs);
    return new PlaywrightSession(context, page);
  }

  async close(): Promise<void> {
    await this.browser.close();
  }
}

class PlaywrightSession implements PageSession {
  private readonly writeLog: WriteRequest[] = [];
  private readonly errors: string[] = [];

  constructor(
    private readonly context: BrowserContext,
    private readonly page: Page,
  ) {
    page.on("pageerror", (err) => this.errors.push(err.message));
    const pending = new Map<object, WriteRequest>();
    page.on("request", (req) => {
      const method = req.method().toUpperCase();
      if (READ_METHODS.has(method)) return;
      const entry: WriteRequest = { method, url: redactUrl(req.url()), status: null };
      pending.set(req, entry);
      this.writeLog.push(entry);
    });
    // "response" fires when the headers arrive, before the page's own code sees them,
    // so the status is recorded before the app can show its confirmation.
    page.on("response", (res) => {
      const entry = pending.get(res.request());
      if (entry === undefined) return;
      pending.delete(res.request());
      entry.status = res.status();
    });
    page.on("requestfailed", (req) => pending.delete(req));
  }

  async goto(url: string): Promise<{ status: number | null }> {
    const res = await this.page.goto(url, { waitUntil: "load" });
    return { status: res?.status() ?? null };
  }

  async reload(): Promise<{ status: number | null }> {
    const res = await this.page.reload({ waitUntil: "load" });
    return { status: res?.status() ?? null };
  }

  async exists(selector: string): Promise<boolean> {
    return (await this.page.locator(selector).count()) > 0;
  }

  async fill(selector: string, value: string): Promise<void> {
    await this.page.locator(selector).fill(value);
  }

  async click(selector: string): Promise<void> {
    await this.page.locator(selector).click();
  }

  async inputValue(selector: string): Promise<string | null> {
    const locator = this.page.locator(selector);
    if ((await locator.count()) === 0) return null;
    return locator.inputValue();
  }

  async waitForText(text: string, timeoutMs: number, selector?: string): Promise<boolean> {
    const locator =
      selector === undefined
        ? this.page.getByText(text, { exact: false }).first()
        : this.page.locator(selector).filter({ hasText: text }).first();
    try {
      await locator.waitFor({ state: "visible", timeout: Math.max(1, timeoutMs) });
      return true;
    } catch {
      return false;
    }
  }

  async waitForSelector(selector: string, timeoutMs: number): Promise<boolean> {
    try {
      await this.page.locator(selector).first().waitFor({ state: "attached", timeout: Math.max(1, timeoutMs) });
      return true;
    } catch {
      return false;
    }
  }

  async fetchJson(url: string): Promise<{ status: number; body: unknown }> {
    // context.request shares this context's cookies, so the reader sees the same session.
    const res = await this.context.request.get(url, { headers: { accept: "application/json" } });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status(), body };
  }

  writes(): WriteRequest[] {
    return [...this.writeLog];
  }

  pageErrors(): string[] {
    return [...this.errors];
  }

  async close(): Promise<void> {
    await this.context.close();
  }
}
