/** A write request (anything but GET, HEAD or OPTIONS) seen during a session. */
export interface WriteRequest {
  method: string;
  /** Origin and path only. Query strings, headers and bodies are never recorded. */
  url: string;
  /** HTTP status, or null when the request failed before a response. */
  status: number | null;
}

export interface SessionOptions {
  navigationTimeoutMs: number;
  actionTimeoutMs: number;
}

/**
 * One isolated browser session: its own cookies and storage. Two sessions from
 * the same driver never share state, which is what the account check relies on.
 */
export interface PageSession {
  goto(url: string): Promise<{ status: number | null }>;
  reload(): Promise<{ status: number | null }>;
  exists(selector: string): Promise<boolean>;
  fill(selector: string, value: string): Promise<void>;
  click(selector: string): Promise<void>;
  /** Current value of an input or textarea, or null when the element is missing. */
  inputValue(selector: string): Promise<string | null>;
  /** Waits until the text shows on the page (or inside selector). Returns false on timeout. */
  waitForText(text: string, timeoutMs: number, selector?: string): Promise<boolean>;
  /** Waits until the selector matches an element. Returns false on timeout. */
  waitForSelector(selector: string, timeoutMs: number): Promise<boolean>;
  /** GET a JSON endpoint with this session's cookies. */
  fetchJson(url: string): Promise<{ status: number; body: unknown }>;
  /** Write requests seen so far, oldest first. */
  writes(): WriteRequest[];
  /** Page script errors seen so far (jsdom) or page errors (Chromium). */
  pageErrors(): string[];
  close(): Promise<void>;
}

export type DriverName = "playwright" | "jsdom";

export interface BrowserDriver {
  readonly name: DriverName;
  /** Human detail such as the browser version. */
  readonly detail: string;
  newSession(options: SessionOptions): Promise<PageSession>;
  close(): Promise<void>;
}

/** Keeps origin and path, drops query and fragment so no token ends up in a report. */
export function redactUrl(raw: string, base?: string): string {
  try {
    const u = new URL(raw, base);
    return `${u.origin}${u.pathname}`;
  } catch {
    return "(unparseable url)";
  }
}

export const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
