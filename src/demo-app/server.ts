import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { DemoScenario } from "../config.js";

/**
 * A tiny profile app with one synthetic user. Each scenario reproduces a
 * different way a "Saved" message can lie, plus the correct behaviour.
 * Everything lives in memory and listens on 127.0.0.1 only.
 */

export const DEMO_USER = {
  email: "ada@example.test",
  password: "synthetic-password",
  initialDisplayName: "Ada Example",
} as const;

export interface DemoAppOptions {
  scenario: DemoScenario;
  /** Delay before a save is applied in the delayed-write scenario. */
  writeDelayMs?: number;
  /** Port to listen on. 0 (default) picks a free port. */
  port?: number;
  /** Optional logger for request lines. The demo app never writes to stdout itself. */
  log?: (line: string) => void;
}

export interface DemoApp {
  url: string;
  scenario: DemoScenario;
  /** Value stored on the server right now. */
  storedDisplayName(): string;
  /** Number of successful and rejected sign-ins so far. */
  loginAttempts(): { ok: number; rejected: number };
  close(): Promise<void>;
}

interface State {
  displayName: string;
  sessions: Set<string>;
  loginsOk: number;
  loginsRejected: number;
  timers: Set<NodeJS.Timeout>;
}

const SESSION_COOKIE = "sp_sid";

export async function startDemoApp(options: DemoAppOptions): Promise<DemoApp> {
  const scenario = options.scenario;
  const writeDelayMs = options.writeDelayMs ?? 1200;
  const state: State = {
    displayName: DEMO_USER.initialDisplayName,
    sessions: new Set(),
    loginsOk: 0,
    loginsRejected: 0,
    timers: new Set(),
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      options.log?.(`demo-app error: ${(err as Error).message}`);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: "internal" });
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    options.log?.(`${req.method} ${url.pathname}`);
    const session = readSession(req, state);

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(302, { location: session ? "/profile" : "/login" }).end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true, scenario });
      return;
    }
    if (req.method === "GET" && url.pathname === "/login") {
      sendHtml(res, 200, loginPage());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/login") {
      const body = await readJson(req);
      const credsOk = body?.email === DEMO_USER.email && body?.password === DEMO_USER.password;
      // invalid-session: the account accepts one session only, so a second
      // clean browser cannot sign in. SaveProof must call this inconclusive.
      const secondLoginBlocked = scenario === "invalid-session" && state.loginsOk >= 1;
      if (!credsOk || secondLoginBlocked) {
        state.loginsRejected++;
        sendJson(res, 401, { ok: false, error: credsOk ? "session_rejected" : "bad_credentials" });
        return;
      }
      state.loginsOk++;
      const sid = randomBytes(16).toString("hex");
      state.sessions.add(sid);
      res.setHeader("set-cookie", `${SESSION_COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax`);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/profile") {
      if (!session) {
        sendHtml(res, 401, signedOutPage());
        return;
      }
      sendHtml(res, 200, profilePage(scenario, state.displayName));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/profile") {
      if (!session) {
        sendJson(res, 401, { ok: false, error: "not_signed_in" });
        return;
      }
      sendJson(res, 200, { displayName: state.displayName });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/profile") {
      if (!session) {
        sendJson(res, 401, { ok: false, error: "not_signed_in" });
        return;
      }
      const body = await readJson(req);
      const next = typeof body?.displayName === "string" ? body.displayName.trim() : "";
      if (next.length === 0 || next.length > 120) {
        sendJson(res, 400, { ok: false, error: "invalid_display_name" });
        return;
      }
      if (scenario === "http200-logic-error") {
        // The bug: a logical error is reported with HTTP 200 and nothing is stored.
        sendJson(res, 200, { ok: false, error: "stale_revision" });
        return;
      }
      if (scenario === "delayed-write") {
        const timer = setTimeout(() => {
          state.displayName = next;
          state.timers.delete(timer);
        }, writeDelayMs);
        state.timers.add(timer);
        sendJson(res, 202, { ok: true, queued: true });
        return;
      }
      state.displayName = next;
      sendJson(res, 200, { ok: true });
      return;
    }
    sendJson(res, 404, { ok: false, error: "not_found" });
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    scenario,
    storedDisplayName: () => state.displayName,
    loginAttempts: () => ({ ok: state.loginsOk, rejected: state.loginsRejected }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const timer of state.timers) clearTimeout(timer);
        state.timers.clear();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function readSession(req: IncomingMessage, state: State): string | null {
  const header = req.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const sid = rest.join("=");
      return state.sessions.has(sid) ? sid : null;
    }
  }
  return null;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 16_384) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(html);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · SaveProof demo</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 3rem auto; padding: 0 1rem; }
  label { display: block; margin-top: 1rem; font-weight: 600; }
  input { width: 100%; padding: .5rem; font-size: 1rem; box-sizing: border-box; }
  button { margin-top: 1rem; padding: .5rem 1rem; font-size: 1rem; }
  [role=status] { margin-top: 1rem; min-height: 1.5rem; }
  .note { color: #555; font-size: .9rem; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function loginPage(): string {
  return layout(
    "Sign in",
    `<h1>Sign in</h1>
<p class="note">Synthetic account only. Nothing here is real.</p>
<form id="login-form" onsubmit="return false">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="off">
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="off">
  <button id="sign-in" type="button">Sign in</button>
</form>
<div id="login-status" role="status" data-state="idle"></div>
<script>
  document.getElementById("sign-in").addEventListener("click", function () {
    var statusEl = document.getElementById("login-status");
    fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        email: document.getElementById("email").value,
        password: document.getElementById("password").value
      })
    }).then(function (res) {
      statusEl.dataset.state = res.ok ? "ok" : "error";
      statusEl.textContent = res.ok ? "Signed in" : "Sign-in rejected";
    }).catch(function () {
      statusEl.dataset.state = "error";
      statusEl.textContent = "Network error";
    });
  });
</script>`,
  );
}

function signedOutPage(): string {
  return layout("Signed out", `<h1>Please sign in</h1><p><a href="/login">Go to sign in</a></p>`);
}

/** Client-side save code for each scenario. The bug is deliberate and labelled. */
function saveScript(scenario: DemoScenario): string {
  if (scenario === "local-only") {
    return `
  // BUG (local-only): the change is kept in this browser only. Another device never sees it.
  var stored = localStorage.getItem("profile.displayName");
  if (stored !== null) field.value = stored;
  save.addEventListener("click", function () {
    localStorage.setItem("profile.displayName", field.value);
    statusEl.textContent = "Saved";
  });`;
  }
  if (scenario === "http200-logic-error") {
    return `
  save.addEventListener("click", function () {
    statusEl.textContent = "Saving…";
    post().then(function (res) {
      // BUG (http200-logic-error): trusts the HTTP status and ignores body.ok.
      statusEl.textContent = res.ok ? "Saved" : "Could not save";
    });
  });`;
  }
  return `
  save.addEventListener("click", function () {
    statusEl.textContent = "Saving…";
    post().then(function (res) {
      return res.json().then(function (body) {
        statusEl.textContent = res.ok && body.ok ? "Saved" : "Could not save";
      });
    }).catch(function () { statusEl.textContent = "Could not save"; });
  });`;
}

function profilePage(scenario: DemoScenario, displayName: string): string {
  return layout(
    "Profile",
    `<h1>Profile</h1>
<p class="note">Scenario: <code id="scenario">${escapeHtml(scenario)}</code></p>
<form id="profile-form" onsubmit="return false">
  <label for="display-name">Display name</label>
  <input id="display-name" name="displayName" value="${escapeHtml(displayName)}" autocomplete="off">
  <button id="save" type="button">Save</button>
</form>
<div id="status" role="status"></div>
<script>
  var field = document.getElementById("display-name");
  var save = document.getElementById("save");
  var statusEl = document.getElementById("status");
  function post() {
    return fetch("/api/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ displayName: field.value })
    });
  }
${saveScript(scenario)}
</script>`,
  );
}
