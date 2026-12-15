import { CookieJar, JSDOM, VirtualConsole } from "jsdom";
import type { BrowserDriver, PageSession, SessionOptions, WriteRequest } from "./types.js";
import { READ_METHODS, redactUrl } from "./types.js";

/**
 * Lightweight driver that runs pages in jsdom, with no browser download.
 *
 * It exists so SaveProof can run its own demo and tests where Chromium is not
 * available. Page scripts run inside this Node process, so use it only with
 * apps you trust (your own local app). Limits: CSS selectors only, no layout,
 * no navigation started by the page itself, and fetch is a small shim built on
 * XMLHttpRequest.
 */
export class JsdomDriver implements BrowserDriver {
  readonly name = "jsdom" as const;
  readonly detail = "jsdom (no browser binary; trusted local apps only)";
  private readonly sessions = new Set<JsdomSession>();

  async newSession(options: SessionOptions): Promise<PageSession> {
    const session = new JsdomSession(options, () => this.sessions.delete(session));
    this.sessions.add(session);
    return session;
  }

  async close(): Promise<void> {
    await Promise.all([...this.sessions].map((s) => s.close()));
  }
}

const MAX_REDIRECTS = 5;

class JsdomSession implements PageSession {
  private readonly jar = new CookieJar();
  /** localStorage per origin, kept across page loads like a real profile. */
  private readonly storage = new Map<string, Map<string, string>>();
  private readonly writeLog: WriteRequest[] = [];
  private readonly errors: string[] = [];
  private dom: JSDOM | null = null;
  private currentUrl: string | null = null;
  private closed = false;

  constructor(
    private readonly options: SessionOptions,
    private readonly onClose: () => void,
  ) {}

  async goto(url: string): Promise<{ status: number | null }> {
    return this.load(url);
  }

  async reload(): Promise<{ status: number | null }> {
    if (this.currentUrl === null) throw new Error("reload() before goto()");
    return this.load(this.currentUrl);
  }

  async exists(selector: string): Promise<boolean> {
    return this.query(selector) !== null;
  }

  async fill(selector: string, value: string): Promise<void> {
    const el = this.require(selector);
    const win = this.window();
    if (!(el instanceof win.HTMLInputElement) && !(el instanceof win.HTMLTextAreaElement)) {
      throw new Error(`Element ${selector} is not an input or textarea`);
    }
    if (el.disabled || el.readOnly) throw new Error(`Element ${selector} is disabled or read-only`);
    el.focus();
    el.value = value;
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
  }

  async click(selector: string): Promise<void> {
    const el = this.require(selector);
    if ((el as HTMLButtonElement).disabled === true) throw new Error(`Element ${selector} is disabled`);
    (el as HTMLElement).click();
    // Let microtasks and timers queued by the click handler start.
    await delay(0);
  }

  async inputValue(selector: string): Promise<string | null> {
    const el = this.query(selector);
    if (el === null) return null;
    const win = this.window();
    if (el instanceof win.HTMLInputElement || el instanceof win.HTMLTextAreaElement || el instanceof win.HTMLSelectElement) {
      return el.value;
    }
    throw new Error(`Element ${selector} has no value (not an input, textarea or select)`);
  }

  async waitForText(text: string, timeoutMs: number, selector?: string): Promise<boolean> {
    return this.poll(timeoutMs, () => {
      const root = selector === undefined ? this.window().document.body : this.query(selector);
      return root !== null && visibleText(root).includes(text);
    });
  }

  async waitForSelector(selector: string, timeoutMs: number): Promise<boolean> {
    return this.poll(timeoutMs, () => this.query(selector) !== null);
  }

  async fetchJson(url: string): Promise<{ status: number; body: unknown }> {
    const res = await this.httpGet(url, "application/json");
    let body: unknown = null;
    try {
      body = JSON.parse(res.text);
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }

  writes(): WriteRequest[] {
    return [...this.writeLog];
  }

  pageErrors(): string[] {
    return [...this.errors];
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.unload();
    this.onClose();
  }

  // ---- internals -------------------------------------------------------

  private window(): JSDOM["window"] {
    if (this.dom === null) throw new Error("No page is open");
    return this.dom.window;
  }

  private query(selector: string): Element | null {
    try {
      return this.window().document.querySelector(selector);
    } catch (err) {
      throw new Error(`Selector ${selector} is not valid CSS (the jsdom driver accepts CSS only): ${(err as Error).message}`);
    }
  }

  private require(selector: string): Element {
    const el = this.query(selector);
    if (el === null) throw new Error(`No element matches ${selector}`);
    return el;
  }

  private async poll(timeoutMs: number, check: () => boolean): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      if (check()) return true;
      if (Date.now() >= end) return false;
      await delay(Math.min(50, Math.max(1, end - Date.now())));
    }
  }

  private unload(): void {
    if (this.dom === null) return;
    const win = this.dom.window;
    try {
      const origin = win.location.origin;
      const map = new Map<string, string>();
      for (let i = 0; i < win.localStorage.length; i++) {
        const key = win.localStorage.key(i);
        if (key !== null) map.set(key, win.localStorage.getItem(key) ?? "");
      }
      this.storage.set(origin, map);
    } catch {
      // Opaque origins have no storage.
    }
    win.close();
    this.dom = null;
  }

  private async httpGet(url: string, accept: string): Promise<{ status: number; text: string; finalUrl: string }> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const cookie = await this.jar.getCookieString(current);
      const res = await fetch(current, {
        redirect: "manual",
        headers: { accept, ...(cookie ? { cookie } : {}) },
        signal: AbortSignal.timeout(this.options.navigationTimeoutMs),
      });
      for (const set of res.headers.getSetCookie()) {
        await this.jar.setCookie(set, current, { ignoreError: true });
      }
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location !== null) {
        current = new URL(location, current).toString();
        continue;
      }
      return { status: res.status, text: await res.text(), finalUrl: current };
    }
    throw new Error(`Too many redirects starting at ${redactUrl(url)}`);
  }

  private async load(url: string): Promise<{ status: number | null }> {
    const res = await this.httpGet(url, "text/html,application/xhtml+xml");
    this.unload();
    const origin = new URL(res.finalUrl).origin;
    const saved = this.storage.get(origin);
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", (err: Error) => {
      // "Not implemented" notices are jsdom limits, not page bugs.
      if (!/^Not implemented/.test(err.message)) this.errors.push(err.message);
    });
    virtualConsole.on("error", (...args: unknown[]) => this.errors.push(args.map(String).join(" ")));
    const writeLog = this.writeLog;
    const dom = new JSDOM(res.text, {
      url: res.finalUrl,
      cookieJar: this.jar,
      runScripts: "dangerously",
      resources: "usable",
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(window) {
        if (saved !== undefined) {
          for (const [k, v] of saved) window.localStorage.setItem(k, v);
        }
        installWriteRecorder(window, writeLog);
        installFetchShim(window);
      },
    });
    this.dom = dom;
    this.currentUrl = res.finalUrl;
    await waitForLoad(dom, this.options.navigationTimeoutMs);
    return { status: res.status };
  }
}

const INVISIBLE_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "HEAD"]);

/**
 * Text a user could read: skips script and style contents, elements with the
 * hidden attribute and inline display:none. jsdom has no layout, so CSS from
 * stylesheets is not taken into account.
 */
export function visibleText(root: Element): string {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? "");
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (INVISIBLE_TAGS.has(el.tagName) || el.hidden || el.style?.display === "none") return;
    for (const child of Array.from(el.childNodes)) walk(child);
  };
  walk(root);
  return parts.join("");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForLoad(dom: JSDOM, timeoutMs: number): Promise<void> {
  const doc = dom.window.document;
  if (doc.readyState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Page did not finish loading within ${timeoutMs} ms`)), timeoutMs);
    dom.window.addEventListener("load", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

type JsdomWindow = JSDOM["window"];

/** Records method, redacted URL and status of every non-read XHR. */
function installWriteRecorder(window: JsdomWindow, log: WriteRequest[]): void {
  const proto = window.XMLHttpRequest.prototype;
  const open = proto.open;
  const send = proto.send;
  const meta = new WeakMap<object, { method: string; url: string }>();
  proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    meta.set(this, { method: String(method).toUpperCase(), url: redactUrl(String(url), window.location.href) });
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;
  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    if (m !== undefined && !READ_METHODS.has(m.method)) {
      const entry: WriteRequest = { method: m.method, url: m.url, status: null };
      log.push(entry);
      this.addEventListener("loadend", () => {
        entry.status = this.status === 0 ? null : this.status;
      });
    }
    return send.call(this, body);
  };
}

/** Minimal fetch() for pages, built on the window's XMLHttpRequest so cookies apply. */
function installFetchShim(window: JsdomWindow): void {
  if (typeof (window as unknown as { fetch?: unknown }).fetch === "function") return;
  const Win = window as unknown as { Promise: PromiseConstructor; XMLHttpRequest: typeof XMLHttpRequest };
  (window as unknown as { fetch: unknown }).fetch = function fetchShim(
    input: string | { url: string },
    init: { method?: string; headers?: Record<string, string>; body?: string | null } = {},
  ) {
    return new Win.Promise((resolve, reject) => {
      const xhr = new Win.XMLHttpRequest();
      const url = typeof input === "string" ? input : input.url;
      xhr.open(init.method ?? "GET", url, true);
      for (const [k, v] of Object.entries(init.headers ?? {})) xhr.setRequestHeader(k, v);
      xhr.onload = () => {
        const text = String(xhr.responseText);
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          statusText: xhr.statusText,
          url: xhr.responseURL,
          headers: { get: (name: string) => xhr.getResponseHeader(name) },
          text: () => Win.Promise.resolve(text),
          json: () => new Win.Promise((ok, fail) => {
            try {
              ok(JSON.parse(text));
            } catch (err) {
              fail(err);
            }
          }),
        });
      };
      xhr.onerror = () => reject(new TypeError("Failed to fetch"));
      xhr.ontimeout = () => reject(new TypeError("Failed to fetch"));
      xhr.send(init.body ?? null);
    });
  };
}
