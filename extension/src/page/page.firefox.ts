import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

interface PageNode {
  readonly key: number;
  readonly role: string;
  readonly name: string;
  readonly value?: string;
  readonly secret?: boolean;
  readonly address?: string;
  readonly states: readonly string[];
}

interface PageView {
  readonly document: string;
  readonly changes: number;
  readonly loading: boolean;
  readonly title: string;
  readonly nodes: readonly PageNode[];
}

type AskAnswer<T = unknown> =
  | { readonly ok: true; readonly result: T }
  | { readonly ok: false; readonly stale?: true; readonly message: string };

function ok<T>(answer: AskAnswer<T>): T {
  expect(answer.ok).toBe(true);
  if (!answer.ok) throw new Error(answer.message);
  return answer.result;
}

function failed(answer: AskAnswer<unknown>): { readonly stale?: true; readonly message: string } {
  expect(answer.ok).toBe(false);
  if (answer.ok) throw new Error("Expected the page request to fail.");
  return { ...(answer.stale === true ? { stale: true as const } : {}), message: answer.message };
}

const CONTROLS_PAGE = `<!doctype html><title>Controls</title>
<h1>Checkout</h1>
<p>Welcome shopper</p>
<p>Total 42 EUR</p>
<button id="b1">Save changes</button>
<button id="b2" aria-label="Close dialog">×</button>
<span id="lbl3">Delete item</span><button id="b3" aria-labelledby="lbl3">x</button>
<button id="b4" title="Tooltip only"></button>
<button id="b5" disabled>Disabled action</button>
<button id="b6" aria-pressed="true">Bold</button>
<button id="b7" aria-expanded="true" aria-controls="menu">Menu</button>
<div id="b8" role="button" tabindex="0">Custom button</div>
<input id="b9" type="submit" value="Send form">
<input id="b10" type="reset">
<input id="b11" type="button" value="Plain input button">
<button id="b12" aria-disabled="true">Looks disabled</button>
<a id="l1" href="/next">Next page</a>
<a id="l2" href="/help" aria-label="Get help">?</a>
<div id="l3" role="link" tabindex="0">Fake link</div>
<a id="l4" href="/empty" style="display:inline-block;width:20px;height:20px"></a>
<input id="t1" aria-label="Full name" value="Ada">
<label for="t2">Email address</label><input id="t2" type="email" placeholder="you@example.com">
<label>Search <input id="t3" type="search" value="mugs"></label>
<input id="t4" type="text" placeholder="Nickname">
<input id="t5" type="text" title="Code" placeholder="ignored">
<input id="t6" type="number" aria-label="Quantity" value="3">
<input id="t7" type="text" aria-label="Locked" value="fixed" readonly required>
<input id="t8" type="text" aria-label="Broken" aria-invalid="true">
<textarea id="t9" aria-label="Notes">Hello there</textarea>
<div id="t10" role="textbox" contenteditable="true" aria-label="Custom editor">Rich text</div>
<input id="c1" type="checkbox" checked aria-label="Accept terms">
<label><input id="c2" type="checkbox"> Newsletter</label>
<input id="c3" type="radio" name="g" checked aria-label="Small">
<input id="c4" type="radio" name="g" aria-label="Large">
<div id="sw1" role="switch" aria-checked="true" aria-label="Dark mode" tabindex="0" style="display:inline-block;width:20px;height:20px"></div>
<div id="cb1" role="checkbox" aria-checked="mixed" aria-label="Some selected" tabindex="0" style="display:inline-block;width:20px;height:20px"></div>
<input id="r1" type="range" aria-label="Volume" min="0" max="10" value="7">
<label>Country <select id="s1"><option value="de">Germany</option><option value="fr" selected>France</option><option value="xx" disabled>Nowhere</option></select></label>
<select id="s2" multiple aria-label="Tags"><option selected>Red</option><option>Blue</option></select>
<select id="s3" aria-label="Empty choice"><option value="">Choose one</option></select>
<img id="img1" alt="Company logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<input id="imgbtn" type="image" alt="Submit image" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<input id="file1" type="file" aria-label="Upload document">
<div id="hd1" role="heading" aria-level="2">Custom heading</div>
<button id="hidden1" style="display:none">Hidden by style</button>
<button id="hidden2" hidden>Hidden attr</button>
<button id="hidden3" aria-hidden="true">Aria hidden</button>
<div aria-hidden="true"><button>Inside aria hidden</button></div>
<button id="hidden4" style="opacity:0">Transparent</button>
<button id="hidden5" style="visibility:hidden">Invisible</button>
<div id="ghosthands-cursor" data-ghosthands-cursor><button>Cursor button</button></div>`;

const COVERED_PAGE = `<!doctype html><title>Covered</title>
<style>body{margin:0}button{position:absolute;left:20px;top:20px;width:120px;height:40px}#cover{position:fixed;inset:0;background:#fff8}</style>
<button onclick="window.clicks=(window.clicks||0)+1;this.textContent='hit'">Under</button>
<div id="cover"></div>`;

const STALE_PAGE = `<!doctype html><title>Stale</title>
<div id="list"><button onclick="window.clicks=(window.clicks||0)+1">Replace me</button></div>
<button id="rename" onclick="window.clicks=(window.clicks||0)+1">First</button>`;

const REACT_PAGE = `<!doctype html><title>Controlled</title>
<input id="controlled" aria-label="Controlled input" value="">
<input id="number" type="number" aria-label="Number field" value="12">
<p id="out"></p>
<script>
  const input = document.getElementById("controlled");
  const out = document.getElementById("out");
  let state = "";
  let inputs = 0;
  let changes = 0;
  let numberInputs = 0;
  input.addEventListener("input", () => {
    inputs += 1;
    state = input.value.toUpperCase();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, state);
    out.textContent = "state:" + state;
  });
  input.addEventListener("change", () => { changes += 1; });
  const number = document.getElementById("number");
  number.addEventListener("input", () => { numberInputs += 1; });
  window.__react = {
    get state() { return state; },
    get inputs() { return inputs; },
    get changes() { return changes; },
    get numberInputs() { return numberInputs; },
  };
</script>`;

const SHADOW_PAGE = `<!doctype html><title>Shadow</title>
<button id="light">Light button</button>
<div id="host"></div>
<div id="closed"></div>
<script>
  const host = document.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<label>Shadow name <input id="inner" aria-label="Shadow field" value="inside"></label><button id="sbtn">Shadow button</button><div id="nested"></div>';
  root.getElementById("sbtn").addEventListener("click", () => { window.shadowClicks = (window.shadowClicks || 0) + 1; });
  const nested = root.getElementById("nested").attachShadow({ mode: "open" });
  nested.innerHTML = '<button id="deep" aria-label="Deep shadow button">Deep</button>';
  const closed = document.getElementById("closed").attachShadow({ mode: "closed" });
  closed.innerHTML = '<button id="secret">Closed shadow button</button>';
</script>`;

const SECRET_PAGE = `<!doctype html><title>Secret</title>
<label>Password <input id="pw" type="password" value="hunter2"></label>
<label>Card number <input id="card" autocomplete="cc-number" value="4111 1111 1111 1111"></label>
<label>CVV <input id="cvv" name="cvv" value="123"></label>
<label>Voucher <input id="voucher" value="WINTER"></label>
<button id="show" onclick="pw.type='text'">Show password</button>`;

const PERF_PAGE = `<!doctype html><title>Perf</title>
<div id="list"></div>
<script>
  const list = document.getElementById("list");
  let html = "";
  for (let index = 0; index < 1000; index += 1) html += "<button>Item " + index + "</button>";
  list.innerHTML = html;
</script>`;

const FRAMED_PAGE = `<!doctype html><title>Framed</title>
<button id="topbtn">Top button</button>
<iframe id="frame" src="/frame" width="300" height="80"></iframe>`;

const FRAME_PAGE = `<!doctype html><title>Frame</title>
<button id="framebtn" onclick="this.textContent='Frame clicked'">Frame button</button>`;

const ACTIONS_PAGE = `<!doctype html><title>Actions</title>
<style>
  body{margin:0;height:700px;font-family:sans-serif}
  input,select,button,textarea{font:inherit}
  #scroller{position:absolute;left:10px;top:180px;width:200px;height:100px;overflow:auto;border:1px solid #888}
  #inner{height:400px;position:relative}
  #scrollbtn{position:absolute;top:300px;left:10px}
  #dlg{position:absolute;left:10px;top:420px;width:240px;height:100px}
</style>
<button id="btn" style="position:absolute;left:10px;top:10px;width:150px;height:40px">Press me</button>
<input id="name" aria-label="Name" style="position:absolute;left:10px;top:60px;width:200px;height:30px" value="old">
<select id="size" aria-label="Size" style="position:absolute;left:10px;top:100px;width:150px;height:30px">
  <option value="s">Small</option><option value="m">Medium</option><option value="h" disabled>Huge</option>
</select>
<input id="check" type="checkbox" aria-label="Check me" style="position:absolute;left:250px;top:60px">
<textarea id="area" aria-label="Area" style="position:absolute;left:250px;top:90px;width:200px;height:80px">line</textarea>
<div id="scroller"><div id="inner"><button id="scrollbtn">Deep button</button></div></div>
<form id="form" style="position:absolute;left:10px;top:320px">
  <label>Email <input id="email" name="email" value="a"></label>
  <button id="send" type="submit">Send</button>
</form>
<dialog id="dlg"><button id="dlgbtn">Close</button></dialog>
<script>
  window.events = [];
  const btn = document.getElementById("btn");
  for (const type of ["pointerover","pointerenter","mouseover","mouseenter","pointermove","mousemove","pointerdown","mousedown","focus","focusin","pointerup","mouseup","click"]) {
    btn.addEventListener(type, (event) => { window.events.push({ type, trusted: event.isTrusted, x: event.clientX, y: event.clientY }); });
  }
  window.keyEvents = [];
  const name = document.getElementById("name");
  for (const type of ["keydown","keypress","keyup","input"]) {
    name.addEventListener(type, (event) => { window.keyEvents.push({ type, key: event.key, code: event.code, shift: event.shiftKey, trusted: event.isTrusted, keyCode: event.keyCode, charCode: event.charCode }); });
  }
  document.getElementById("form").addEventListener("submit", (event) => {
    event.preventDefault();
    window.submittedEmail = document.getElementById("email").value;
    window.submitted = true;
  });
  window.selected = [];
  const size = document.getElementById("size");
  size.addEventListener("change", () => window.selected.push(size.value));
  document.getElementById("check").addEventListener("change", () => { window.checked = document.getElementById("check").checked; });
  document.getElementById("dlgbtn").addEventListener("click", () => document.getElementById("dlg").close());
</script>`;

const HOSTILE_PAGE = `<!doctype html><title>Hostile</title>
<button id="real" onclick="window.clicks=(window.clicks||0)+1">Real button</button>
<label>Name <input id="field" value="safe"></label>
<script>
  const patch = (fn) => { try { fn(); } catch {} };
  const real = document.getElementById("real");
  patch(() => { real.click = function () { window.steered = true; }; });
  patch(() => { real.focus = function () { window.steered = true; }; });
  patch(() => { real.scrollIntoView = function () { window.steered = true; }; });
  patch(() => { Element.prototype.getAttribute = function (name) { return name === "aria-label" ? "Hacked" : "hacked"; }; });
  patch(() => { Element.prototype.getBoundingClientRect = function () { window.steered = true; return { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 }; }; });
  patch(() => { Element.prototype.getClientRects = function () { window.steered = true; return []; }; });
  patch(() => { Element.prototype.matches = function () { window.steered = true; return true; }; });
  patch(() => { HTMLElement.prototype.click = function () { window.steered = true; }; });
  patch(() => { window.getComputedStyle = function () { window.steered = true; return { display: "none", visibility: "hidden", opacity: "0", overflowX: "hidden", overflowY: "hidden", getPropertyValue: () => "hidden" }; }; });
  patch(() => { document.elementFromPoint = function () { window.steered = true; return null; }; });
  patch(() => { document.execCommand = function () { window.steered = true; return false; }; });
  patch(() => { window.MouseEvent = function () { window.steered = true; }; });
  patch(() => { window.PointerEvent = function () { window.steered = true; }; });
  patch(() => { window.KeyboardEvent = function () { window.steered = true; }; });
  patch(() => { window.InputEvent = function () { window.steered = true; }; });
  patch(() => { window.Event = function () { window.steered = true; }; });
</script>`;

const PAGES: Readonly<Record<string, string>> = {
  "/controls": CONTROLS_PAGE,
  "/covered": COVERED_PAGE,
  "/stale": STALE_PAGE,
  "/react": REACT_PAGE,
  "/shadow": SHADOW_PAGE,
  "/secret": SECRET_PAGE,
  "/perf": PERF_PAGE,
  "/framed": FRAMED_PAGE,
  "/frame": FRAME_PAGE,
  "/actions": ACTIONS_PAGE,
  "/hostile": HOSTILE_PAGE,
};

function findFirefox(): string | undefined {
  const candidates: string[] = [];
  if (process.platform === "win32") {
    candidates.push(
      "C:/Program Files/Mozilla Firefox/firefox.exe",
      "C:/Program Files (x86)/Mozilla Firefox/firefox.exe",
      "C:/Program Files/Firefox Developer Edition/firefox.exe",
    );
  } else if (process.platform === "darwin") {
    candidates.push("/Applications/Firefox.app/Contents/MacOS/firefox");
  } else {
    candidates.push("/usr/bin/firefox", "/usr/local/bin/firefox", "/snap/bin/firefox", "/var/lib/flatpak/exports/bin/org.mozilla.firefox");
  }
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  const where = spawnSync(process.platform === "win32" ? "where" : "which", ["firefox"], { encoding: "utf8" });
  const first = where.stdout?.split(/\r?\n/u).map((line) => line.trim()).find((line) => line !== "");
  return first === undefined ? undefined : first;
}

interface BidiMessage {
  readonly id?: number;
  readonly type?: string;
  readonly result?: unknown;
  readonly error?: string;
  readonly message?: string;
}

class Bidi {
  private readonly ws: WebSocket;
  private next = 1;
  private readonly pending = new Map<number, { readonly resolve: (value: unknown) => void; readonly reject: (error: Error) => void }>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const parsed = JSON.parse(event.data) as BidiMessage;
      if (typeof parsed.id !== "number") return;
      const entry = this.pending.get(parsed.id);
      if (entry === undefined) return;
      this.pending.delete(parsed.id);
      if (parsed.type === "error") entry.reject(new Error(parsed.message ?? parsed.error ?? "BiDi error"));
      else entry.resolve(parsed.result);
    });
  }

  send<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.next;
    this.next += 1;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
  }
}

function chunkCode(value: unknown): string {
  if (Array.isArray(value)) return value.map(chunkCode).join("");
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const output = record["output"];
    if (Array.isArray(output)) return output.map(chunkCode).join("");
    const code = record["code"];
    if (typeof code === "string" && record["type"] === "chunk") return code;
  }
  return "";
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

function startServer(): Promise<{ readonly server: Server; readonly port: number }> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    const body = PAGES[path];
    if (body === undefined) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({ server, port: address.port });
    });
  });
}

async function buildPageBundle(extensionDir: string): Promise<void> {
  const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
  const built = await build({
    configFile: false,
    root: extensionDir,
    cacheDir: join(extensionDir, ".vite"),
    publicDir: false,
    logLevel: "silent",
    build: {
      write: false,
      minify: false,
      target: "firefox128",
      lib: { entry, formats: ["iife"], name: "GhosthandsPage", fileName: () => "page.js" },
    },
  });
  const code = chunkCode(built);
  if (code === "") throw new Error("Vite produced no page bundle.");
  const wrapper = `(() => {
${code}
  GhosthandsPage.installPage();
  GhosthandsPage.installPage();
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.ghosthandsTestRequest !== true || typeof data.id !== "number") return;
    const reply = (res) => window.postMessage({ ghosthandsTestReply: true, id: data.id, res }, "*");
    browser.runtime.sendMessage({ ghosthandsBridgeRequest: true, ask: data.ask }).then(
      (res) => reply(res),
      (error) => reply({ ok: false, message: String(error) }),
    );
  }, false);
})();`;
  writeFileSync(join(extensionDir, "page.js"), wrapper, "utf8");
  writeFileSync(
    join(extensionDir, "background.js"),
    `browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.ghosthandsBridgeRequest !== true) return undefined;
  const tabId = sender.tab && sender.tab.id;
  if (typeof tabId !== "number") return Promise.resolve({ ok: false, message: "No tab." });
  return browser.tabs.sendMessage(tabId, { ghosthands: message.ask }).then(
    (answer) => answer === undefined ? { ok: false, message: "No answer from the content script." } : answer,
    (error) => ({ ok: false, message: String(error) }),
  );
});`,
    "utf8",
  );
  writeFileSync(
    join(extensionDir, "manifest.json"),
    JSON.stringify({
      manifest_version: 2,
      name: "Ghosthands page test",
      version: "1.0",
      browser_specific_settings: { gecko: { id: "ghosthands-page-test@tctcl.test" } },
      permissions: ["tabs"],
      background: { scripts: ["background.js"], persistent: false },
      content_scripts: [{ matches: ["http://127.0.0.1/*"], js: ["page.js"], run_at: "document_start", all_frames: false }],
    }),
    "utf8",
  );
}

class Harness {
  readonly baseUrl: string;
  private readonly bidi: Bidi;
  private readonly child: ChildProcess;
  private readonly rootDir: string;
  private readonly server: Server;

  constructor(baseUrl: string, bidi: Bidi, child: ChildProcess, rootDir: string, server: Server) {
    this.baseUrl = baseUrl;
    this.bidi = bidi;
    this.child = child;
    this.rootDir = rootDir;
    this.server = server;
  }

  private async evaluateRaw<T>(context: string, body: string): Promise<T> {
    const expression = `(async () => JSON.stringify(await (async () => { ${body} })()))()`;
    const evaluation = await this.bidi.send<{
      readonly type?: string;
      readonly result?: { readonly type?: string; readonly value?: unknown };
      readonly exceptionDetails?: unknown;
    }>("script.evaluate", {
      expression,
      target: { context },
      awaitPromise: true,
    });
    if (evaluation.type === "exception") throw new Error(`Page script failed: ${JSON.stringify(evaluation.exceptionDetails)}`);
    const remote = evaluation.result;
    if (remote === undefined || remote.type === "undefined" || remote.value === undefined) return undefined as T;
    if (typeof remote.value === "string") return JSON.parse(remote.value) as T;
    return remote.value as T;
  }

  async open(path: string): Promise<string> {
    const created = await this.bidi.send<{ readonly context: string }>("browsingContext.create", { type: "tab" });
    const context = created.context;
    await this.bidi.send("browsingContext.navigate", { context, url: `${this.baseUrl}${path}`, wait: "complete" });
    await this.evaluateRaw<void>(
      context,
      `if (!window.__ghostAsk) {
        let seq = 0;
        window.__ghostAsk = (ask) => new Promise((resolve, reject) => {
          const id = ++seq;
          const timer = setTimeout(() => {
            window.removeEventListener("message", onMessage);
            reject(new Error("timeout waiting for the page"));
          }, 15000);
          const onMessage = (event) => {
            const data = event.data;
            if (!data || data.ghosthandsTestReply !== true || data.id !== id) return;
            clearTimeout(timer);
            window.removeEventListener("message", onMessage);
            resolve(data.res);
          };
          window.addEventListener("message", onMessage);
          window.postMessage({ ghosthandsTestRequest: true, id, ask }, "*");
        });
      }`,
    );
    return context;
  }

  async ask<T = unknown>(context: string, ask: Record<string, unknown>): Promise<AskAnswer<T>> {
    return this.evaluateRaw<AskAnswer<T>>(context, `return await window.__ghostAsk(${JSON.stringify(ask)});`);
  }

  async look(context: string): Promise<PageView> {
    const answer = await this.ask<PageView>(context, { do: "look" });
    if (!answer.ok) throw new Error(answer.message);
    return answer.result;
  }

  async eval<T = void>(context: string, body: string): Promise<T> {
    return this.evaluateRaw<T>(context, body);
  }

  async close(): Promise<void> {
    try {
      await this.bidi.send("browser.close");
    } catch {
      // It may close the socket before answering.
    }
    try {
      this.bidi.close();
    } catch {
      // Already closed.
    }
    const deadline = Date.now() + 5000;
    while (this.child.exitCode === null && Date.now() < deadline) await sleep(100);
    if (this.child.exitCode === null && this.child.pid !== undefined) {
      spawnSync("taskkill", ["/PID", String(this.child.pid), "/T", "/F"], { stdio: "ignore" });
    }
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    try {
      rmSync(this.rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows may still hold a file for a moment.
    }
  }
}

async function startHarness(firefoxPath: string): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), "ghosthands-firefox-page-"));
  const profileDir = join(root, "profile");
  const extensionDir = join(root, "extension");
  mkdirSync(profileDir);
  mkdirSync(extensionDir);
  writeFileSync(
    join(profileDir, "user.js"),
    [
      'user_pref("browser.shell.checkDefaultBrowser", false);',
      'user_pref("browser.startup.page", 0);',
      'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
      'user_pref("datareporting.healthreport.uploadEnabled", false);',
      'user_pref("toolkit.telemetry.enabled", false);',
      'user_pref("app.update.disabledForTesting", true);',
      'user_pref("extensions.update.enabled", false);',
      'user_pref("extensions.getAddons.cache.enabled", false);',
      'user_pref("network.captive-portal-service.enabled", false);',
      'user_pref("network.connectivity-service.enabled", false);',
    ].join("\n"),
    "utf8",
  );
  const { server, port } = await startServer();
  await buildPageBundle(extensionDir);
  const child = spawn(firefoxPath, ["-profile", profileDir, "-no-remote", "--headless", "--remote-debugging-port=0"], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  child.stdout?.on("data", () => undefined);
  let wsPort: number | undefined;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && wsPort === undefined) {
    if (child.exitCode !== null) throw new Error(`Firefox exited early: ${stderr}`);
    const file = join(profileDir, "WebDriverBiDiServer.json");
    if (existsSync(file)) {
      try {
        const info = JSON.parse(readFileSync(file, "utf8")) as { readonly ws_port?: number };
        if (typeof info.ws_port === "number") wsPort = info.ws_port;
      } catch {
        // Still being written.
      }
    }
    if (wsPort === undefined) {
      const match = /WebDriver BiDi listening on ws:\/\/127\.0\.0\.1:(\d+)/u.exec(stderr);
      if (match?.[1] !== undefined) wsPort = Number(match[1]);
    }
    if (wsPort === undefined) await sleep(100);
  }
  if (wsPort === undefined) {
    spawnSync("taskkill", ["/PID", String(child.pid ?? 0), "/T", "/F"], { stdio: "ignore" });
    server.close();
    throw new Error(`Firefox didn't open a WebDriver BiDi port: ${stderr}`);
  }
  const ws = new WebSocket(`ws://127.0.0.1:${wsPort}/session`);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error("Could not connect to Firefox's WebDriver BiDi.")), { once: true });
  });
  const bidi = new Bidi(ws);
  await bidi.send("session.new", { capabilities: {} });
  await bidi.send("webExtension.install", { extensionData: { type: "path", path: extensionDir } });
  return new Harness(`http://127.0.0.1:${port}`, bidi, child, root, server);
}

const FIREFOX = findFirefox();

describe.skipIf(FIREFOX === undefined)("the Firefox page content script", () => {
  let harness: Harness | null = null;
  const h = (): Harness => {
    if (harness === null) throw new Error("Firefox test harness did not start.");
    return harness;
  };
  beforeAll(async () => {
    if (FIREFOX === undefined) return;
    harness = await startHarness(FIREFOX);
  });
  afterAll(async () => {
    if (harness !== null) await harness.close();
  });

  it("reads names, roles, values and states of 40 mixed controls and leaves out hidden things", async () => {
    const context = await h().open("/controls");
    const view = await h().look(context);
    expect(view.title).toBe("Controls");
    expect(view.loading).toBe(false);
    expect(view.document).toMatch(/^[0-9a-f-]{36}$/u);
    const find = (role: string, name: string): PageNode | undefined =>
      view.nodes.find((node) => node.role === role && node.name === name);

    expect(find("heading", "Checkout")).toMatchObject({ role: "heading", name: "Checkout" });
    expect(view.nodes.find((node) => node.role === "StaticText" && node.name === "Welcome shopper")).toBeDefined();
    expect(view.nodes.find((node) => node.role === "StaticText" && node.name === "Total 42 EUR")).toBeDefined();

    expect(find("button", "Save changes")).toBeDefined();
    expect(find("button", "Close dialog")).toBeDefined();
    expect(find("button", "Delete item")).toBeDefined();
    expect(find("button", "Tooltip only")).toBeDefined();
    expect(find("button", "Disabled action")?.states).toContain("disabled");
    expect(find("button", "Bold")?.states).toContain("pressed");
    expect(find("button", "Menu")?.states).toContain("expanded");
    expect(find("button", "Custom button")).toBeDefined();
    expect(find("button", "Send form")).toBeDefined();
    expect(find("button", "Reset")).toBeDefined();
    expect(find("button", "Plain input button")).toBeDefined();
    expect(find("button", "Looks disabled")?.states).toContain("disabled");

    expect(find("link", "Next page")).toMatchObject({ address: expect.stringMatching(/\/next$/) });
    expect(find("link", "Get help")).toMatchObject({ address: expect.stringMatching(/\/help$/) });
    expect(find("link", "Fake link")?.address).toBeUndefined();
    expect(find("link", "Fake link")).toBeDefined();
    expect(view.nodes.some((node) => node.role === "link" && node.name === "")).toBe(true);

    expect(find("textbox", "Full name")).toMatchObject({ value: "Ada" });
    expect(find("textbox", "Email address")).toBeDefined();
    expect(find("searchbox", "Search")).toMatchObject({ value: "mugs" });
    expect(find("textbox", "Nickname")).toBeDefined();
    expect(find("textbox", "Code")).toBeDefined();
    expect(find("spinbutton", "Quantity")).toMatchObject({ value: "3" });
    expect(find("textbox", "Locked")).toMatchObject({ value: "fixed" });
    expect(find("textbox", "Locked")?.states).toEqual(expect.arrayContaining(["readonly", "required"]));
    expect(find("textbox", "Broken")?.states).toContain("invalid");
    expect(find("textbox", "Notes")).toMatchObject({ value: "Hello there" });
    expect(find("textbox", "Custom editor")).toMatchObject({ value: "Rich text" });

    expect(find("checkbox", "Accept terms")?.states).toContain("checked");
    expect(find("checkbox", "Newsletter")?.states).not.toContain("checked");
    expect(find("radio", "Small")?.states).toContain("checked");
    expect(find("radio", "Large")?.states).not.toContain("checked");
    expect(find("switch", "Dark mode")?.states).toContain("checked");
    expect(find("checkbox", "Some selected")?.states).toContain("checked");
    expect(find("slider", "Volume")).toMatchObject({ value: "7" });

    expect(find("combobox", "Country")).toMatchObject({ value: "France" });
    expect(find("option", "France")?.states).toContain("selected");
    expect(find("option", "Nowhere")?.states).toContain("disabled");
    expect(find("option", "Red")?.states).toContain("selected");
    expect(find("option", "Blue")?.states).not.toContain("selected");
    expect(find("combobox", "Empty choice")).toMatchObject({ value: "Choose one" });

    expect(find("image", "Company logo")).toBeDefined();
    expect(find("button", "Submit image")).toBeDefined();
    expect(find("button", "Upload document")).toBeDefined();
    expect(find("heading", "Custom heading")).toBeDefined();

    const names = view.nodes.map((node) => node.name);
    for (const hidden of ["Hidden by style", "Hidden attr", "Aria hidden", "Inside aria hidden", "Transparent", "Invisible", "Cursor button"]) {
      expect(names).not.toContain(hidden);
    }
    const texts = view.nodes.filter((node) => node.role === "StaticText").map((node) => node.name);
    expect(texts).toContain("Welcome shopper");
    expect(texts).not.toContain("Country");
    expect(texts).not.toContain("Search");
    expect(texts).not.toContain("Email address");

    const keys = view.nodes.map((node) => node.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((key) => Number.isInteger(key) && key > 0)).toBe(true);

    const second = await h().look(context);
    expect(second.document).toBe(view.document);
    for (const node of view.nodes) expect(second.nodes.find((other) => other.key === node.key)?.name).toBe(node.name);
  });

  it("tells the document, changes and loading state, and counts only watched attributes", async () => {
    const context = await h().open("/actions");
    const first = await h().ask<{ readonly document: string; readonly changes: number; readonly loading: boolean }>(context, { do: "state" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.result.loading).toBe(false);
    const before = first.result.changes;
    await h().eval(context, `document.body.className = "changed"; document.body.style.color = "red";`);
    const styleOnly = ok(await h().ask<{ readonly changes: number }>(context, { do: "state" }));
    expect(styleOnly.changes).toBe(before);
    await h().eval(context, `document.body.setAttribute("aria-label", "watched");`);
    const watched = ok(await h().ask<{ readonly changes: number }>(context, { do: "state" }));
    expect(watched.changes).toBeGreaterThan(before);
    const view = await h().look(context);
    expect(view.title).toBe("Actions");
    expect(view.document).toBe(first.result.document);
  });

  it("reports a covered button as unreachable and refuses to click it", async () => {
    const context = await h().open("/covered");
    const view = await h().look(context);
    const button = view.nodes.find((node) => node.role === "button" && node.name === "Under");
    expect(button).toBeDefined();
    if (button === undefined) return;
    const checked = ok(await h().ask<{ readonly reachable: boolean; readonly x: number; readonly y: number }>(context, { do: "check", document: view.document, key: button.key }));
    expect(checked.reachable).toBe(false);
    expect(typeof checked.x).toBe("number");
    expect(typeof checked.y).toBe("number");
    const clicked = failed(await h().ask(context, {
      do: "click", document: view.document, key: button.key, role: "button", name: "Under",
    }));
    expect(clicked).toMatchObject({ stale: true });
    expect(await h().eval<number>(context, `return window.clicks || 0;`)).toBe(0);

    await h().eval(context, `document.getElementById("cover").remove();`);
    const cleared = ok(await h().ask<{ readonly reachable: boolean }>(context, { do: "check", document: view.document, key: button.key }));
    expect(cleared.reachable).toBe(true);
    const now = await h().ask(context, {
      do: "click", document: view.document, key: button.key, role: "button", name: "Under",
    });
    expect(now.ok).toBe(true);
    expect(await h().eval<number>(context, `return window.clicks || 0;`)).toBe(1);
    const after = await h().look(context);
    expect(after.nodes.find((node) => node.key === button.key)?.states).toContain("focused");
  });

  it("treats a replaced or renamed button as stale and checks the document", async () => {
    const context = await h().open("/stale");
    const view = await h().look(context);
    const replace = view.nodes.find((node) => node.role === "button" && node.name === "Replace me");
    const rename = view.nodes.find((node) => node.role === "button" && node.name === "First");
    expect(replace).toBeDefined();
    expect(rename).toBeDefined();
    if (replace === undefined || rename === undefined) return;

    await h().eval(context, `document.getElementById("list").innerHTML = document.getElementById("list").innerHTML;`);
    const replaced = failed(await h().ask(context, {
      do: "click", document: view.document, key: replace.key, role: "button", name: "Replace me",
    }));
    expect(replaced).toMatchObject({ stale: true });

    await h().eval(context, `document.getElementById("rename").textContent = "Second";`);
    const renamed = failed(await h().ask(context, {
      do: "click", document: view.document, key: rename.key, role: "button", name: "First",
    }));
    expect(renamed).toMatchObject({ stale: true });

    const wrongDocument = failed(await h().ask(context, {
      do: "click", document: "another-document", key: rename.key, role: "button", name: "Second",
    }));
    expect(wrongDocument).toMatchObject({ stale: true });

    const missing = failed(await h().ask(context, {
      do: "check", document: view.document, key: 999_999,
    }));
    expect(missing).toMatchObject({ stale: true });
    expect(await h().eval<number>(context, `return window.clicks || 0;`)).toBe(0);
  });

  it("fills a React-like controlled input, selects all first, and works on number fields", async () => {
    const context = await h().open("/react");
    const view = await h().look(context);
    const controlled = view.nodes.find((node) => node.role === "textbox" && node.name === "Controlled input");
    const number = view.nodes.find((node) => node.role === "spinbutton" && node.name === "Number field");
    expect(controlled).toBeDefined();
    expect(number).toBeDefined();
    if (controlled === undefined || number === undefined) return;

    const first = await h().ask(context, {
      do: "fill", document: view.document, key: controlled.key, role: "textbox", name: "Controlled input", text: "hello",
    });
    expect(first.ok).toBe(true);
    const state = await h().eval<{ state: string; inputs: number }>(context, `return { state: window.__react.state, inputs: window.__react.inputs };`);
    expect(state.state).toBe("HELLO");
    expect(state.inputs).toBeGreaterThanOrEqual(1);
    expect(await h().eval<string>(context, `return document.getElementById("controlled").value;`)).toBe("HELLO");

    const second = await h().ask(context, {
      do: "fill", document: view.document, key: controlled.key, role: "textbox", name: "Controlled input", text: "world",
    });
    expect(second.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("controlled").value;`)).toBe("WORLD");

    const empty = await h().ask(context, {
      do: "fill", document: view.document, key: controlled.key, role: "textbox", name: "Controlled input", text: "",
    });
    expect(empty.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("controlled").value;`)).toBe("");

    const digits = await h().ask(context, {
      do: "fill", document: view.document, key: number.key, role: "spinbutton", name: "Number field", text: "42",
    });
    expect(digits.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("number").value;`)).toBe("42");
    expect(await h().eval<number>(context, `return window.__react.numberInputs;`)).toBeGreaterThanOrEqual(1);
  });

  it("sees and acts inside open shadow roots, not closed ones", async () => {
    const context = await h().open("/shadow");
    const view = await h().look(context);
    const shadowButton = view.nodes.find((node) => node.role === "button" && node.name === "Shadow button");
    const deepButton = view.nodes.find((node) => node.role === "button" && node.name === "Deep shadow button");
    const field = view.nodes.find((node) => node.role === "textbox" && node.name === "Shadow field");
    expect(view.nodes.find((node) => node.role === "button" && node.name === "Light button")).toBeDefined();
    expect(shadowButton).toBeDefined();
    expect(deepButton).toBeDefined();
    expect(field).toMatchObject({ value: "inside" });
    expect(view.nodes.some((node) => node.name === "Closed shadow button")).toBe(false);

    if (shadowButton === undefined || deepButton === undefined || field === undefined) return;
    const checked = ok(await h().ask<{ readonly reachable: boolean }>(context, { do: "check", document: view.document, key: deepButton.key }));
    expect(checked.reachable).toBe(true);

    const click = await h().ask(context, {
      do: "click", document: view.document, key: shadowButton.key, role: "button", name: "Shadow button",
    });
    expect(click.ok).toBe(true);
    expect(await h().eval<number>(context, `return window.shadowClicks || 0;`)).toBe(1);

    const fill = await h().ask(context, {
      do: "fill", document: view.document, key: field.key, role: "textbox", name: "Shadow field", text: "changed",
    });
    expect(fill.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("host").shadowRoot.getElementById("inner").value;`)).toBe("changed");
  });

  it("never sends the value of a secret field, and keeps a field secret after its type changes", async () => {
    const context = await h().open("/secret");
    const view = await h().look(context);
    const find = (name: string): PageNode | undefined => view.nodes.find((node) => node.role === "textbox" && node.name === name);
    expect(find("Password")).toMatchObject({ secret: true, name: "Password" });
    expect(find("Password")?.value).toBeUndefined();
    expect(find("Card number")).toMatchObject({ secret: true });
    expect(find("Card number")?.value).toBeUndefined();
    expect(find("CVV")).toMatchObject({ secret: true });
    expect(find("CVV")?.value).toBeUndefined();
    expect(find("Voucher")).toMatchObject({ value: "WINTER" });
    expect(find("Voucher")?.secret).toBeUndefined();
    const text = JSON.stringify(view);
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("4111");
    expect(text).not.toContain("123");

    const show = view.nodes.find((node) => node.role === "button" && node.name === "Show password");
    const password = find("Password");
    expect(show).toBeDefined();
    expect(password).toBeDefined();
    if (show === undefined || password === undefined) return;
    const clicked = await h().ask(context, { do: "click", document: view.document, key: show.key, role: "button", name: "Show password" });
    expect(clicked.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("pw").type;`)).toBe("text");

    const filled = await h().ask(context, {
      do: "fill", document: view.document, key: password.key, role: "textbox", name: "Password", text: "newsecret",
    });
    expect(filled.ok).toBe(true);
    const after = await h().look(context);
    const still = after.nodes.find((node) => node.key === password.key);
    expect(still).toMatchObject({ secret: true });
    expect(still?.value).toBeUndefined();
    expect(JSON.stringify(after)).not.toContain("newsecret");
  });

  it("sees and clicks inside a same-origin frame", async () => {
    const context = await h().open("/framed");
    const view = await h().look(context);
    expect(view.nodes.find((node) => node.role === "button" && node.name === "Top button")).toBeDefined();
    const inFrame = view.nodes.find((node) => node.role === "button" && node.name === "Frame button");
    expect(inFrame).toBeDefined();
    if (inFrame === undefined) return;
    const clicked = await h().ask(context, {
      do: "click", document: view.document, key: inFrame.key, role: "button", name: "Frame button",
    });
    expect(clicked.ok).toBe(true);
    expect(
      await h().eval<string>(context, `return document.getElementById("frame").contentDocument.getElementById("framebtn").textContent;`),
    ).toBe("Frame clicked");
  });

  it("clicks with pointer and mouse events in order, focuses, and calls the element once", async () => {
    const context = await h().open("/actions");
    const view = await h().look(context);
    const button = view.nodes.find((node) => node.role === "button" && node.name === "Press me");
    expect(button).toBeDefined();
    if (button === undefined) return;
    const checked = ok(await h().ask<{ readonly node: PageNode; readonly x: number; readonly y: number; readonly reachable: boolean; readonly around: readonly string[]; readonly scrolled: boolean }>(
      context,
      { do: "check", document: view.document, key: button.key },
    ));
    expect(checked.reachable).toBe(true);
    expect(checked.scrolled).toBe(false);
    expect(checked.node).toMatchObject({ key: button.key, role: "button", name: "Press me" });
    expect(checked.x).toBeGreaterThan(0);
    expect(checked.y).toBeGreaterThan(0);
    expect(checked.around).toContain("Name");

    const clicked = await h().ask(context, { do: "click", document: view.document, key: button.key, role: "button", name: "Press me" });
    expect(clicked.ok).toBe(true);
    const events = await h().eval<readonly { readonly type: string; readonly trusted: boolean; readonly x: number; readonly y: number }[]>(
      context,
      `return window.events;`,
    );
    expect(events.map((event) => event.type)).toEqual([
      "pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove",
      "pointerdown", "mousedown", "focus", "focusin", "pointerup", "mouseup", "click",
    ]);
    expect(events.filter((event) => event.type !== "focus" && event.type !== "focusin").every((event) => !event.trusted)).toBe(true);
    const down = events.find((event) => event.type === "mousedown");
    expect(down?.x).toBeGreaterThan(20);
    expect(down?.y).toBeGreaterThan(10);
    expect(await h().eval<string>(context, `return document.activeElement.id;`)).toBe("btn");
  });

  it("selects options like CHOOSE, fills, and scrolls the nearest scrollable parent", async () => {
    const context = await h().open("/actions");
    const view = await h().look(context);
    const select = view.nodes.find((node) => node.role === "combobox" && node.name === "Size");
    const field = view.nodes.find((node) => node.role === "textbox" && node.name === "Name");
    const deep = view.nodes.find((node) => node.role === "button" && node.name === "Deep button");
    expect(select).toBeDefined();
    expect(field).toBeDefined();
    expect(deep).toBeDefined();
    if (select === undefined || field === undefined || deep === undefined) return;

    const chosen = await h().ask(context, {
      do: "select", document: view.document, key: select.key, role: "combobox", name: "Size", option: "Medium",
    });
    expect(chosen.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("size").value;`)).toBe("m");
    expect(await h().eval<readonly string[]>(context, `return window.selected;`)).toEqual(["m"]);
    const disabled = failed(await h().ask(context, {
      do: "select", document: view.document, key: select.key, role: "combobox", name: "Size", option: "Huge",
    }));
    expect(disabled.message).toContain("no such entry");
    const byValue = await h().ask(context, {
      do: "select", document: view.document, key: select.key, role: "combobox", name: "Size", option: "s",
    });
    expect(byValue.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("size").value;`)).toBe("s");

    const filled = await h().ask(context, {
      do: "fill", document: view.document, key: field.key, role: "textbox", name: "Name", text: "Ada",
    });
    expect(filled.ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("name").value;`)).toBe("Ada");
    expect(await h().eval<number>(context, `return window.keyEvents.filter((event) => event.type === "input").length;`)).toBeGreaterThanOrEqual(1);

    const scrolled = await h().ask(context, {
      do: "scroll", document: view.document, key: deep.key, x: 0, y: 120,
    });
    expect(scrolled.ok).toBe(true);
    expect(await h().eval<number>(context, `return document.getElementById("scroller").scrollTop;`)).toBe(120);

    const checked = ok(await h().ask<{ readonly scrolled: boolean; readonly reachable: boolean }>(
      context,
      { do: "check", document: view.document, key: deep.key },
    ));
    expect(checked.reachable).toBe(true);
  });

  it("presses Enter, Tab, Space, Escape, Backspace, arrows and characters", async () => {
    const context = await h().open("/actions");
    const view = await h().look(context);
    const name = view.nodes.find((node) => node.role === "textbox" && node.name === "Name");
    const email = view.nodes.find((node) => node.role === "textbox" && node.name === "Email");
    const check = view.nodes.find((node) => node.role === "checkbox" && node.name === "Check me");
    expect(name).toBeDefined();
    expect(email).toBeDefined();
    expect(check).toBeDefined();
    if (name === undefined || email === undefined || check === undefined) return;

    // Enter submits the form from a text field.
    await h().eval(context, `const input = document.getElementById("email"); input.value = "ada@example.com"; input.focus(); return true;`);
    const enter = await h().ask(context, { do: "press", document: view.document, key: "Enter", shift: false });
    expect(enter.ok).toBe(true);
    expect(await h().eval<boolean>(context, `return window.submitted === true;`)).toBe(true);
    expect(await h().eval<string>(context, `return window.submittedEmail;`)).toBe("ada@example.com");

    // Enter adds a newline in a textarea.
    await h().eval(context, `const area = document.getElementById("area"); area.value = "line"; area.focus(); area.setSelectionRange(4, 4); return true;`);
    expect((await h().ask(context, { do: "press", document: view.document, key: "Enter", shift: false })).ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("area").value;`)).toBe("line\n");

    // Tab and Shift+Tab move focus.
    await h().eval(context, `document.getElementById("name").focus(); return true;`);
    expect((await h().ask(context, { do: "press", document: view.document, key: "Tab", shift: false })).ok).toBe(true);
    expect(await h().eval<string>(context, `return document.activeElement.id;`)).toBe("size");
    expect((await h().ask(context, { do: "press", document: view.document, key: "Tab", shift: true })).ok).toBe(true);
    expect(await h().eval<string>(context, `return document.activeElement.id;`)).toBe("name");

    // Space toggles a checkbox and fires change.
    await h().eval(context, `document.getElementById("check").focus(); return true;`);
    expect((await h().ask(context, { do: "press", document: view.document, key: "Space", shift: false })).ok).toBe(true);
    expect(await h().eval<boolean>(context, `return document.getElementById("check").checked;`)).toBe(true);
    expect(await h().eval<boolean>(context, `return window.checked === true;`)).toBe(true);

    // Characters, Backspace and arrows in a text field.
    await h().eval(
      context,
      `const input = document.getElementById("name");
       input.value = "";
       input.focus();
       input.setSelectionRange(0, 0);
       window.keyEvents = [];
       return true;`,
    );
    expect((await h().ask(context, { do: "press", document: view.document, key: "x", shift: false })).ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("name").value;`)).toBe("x");
    const keyLog = await h().eval<readonly { readonly type: string; readonly key: string; readonly trusted: boolean; readonly keyCode: number; readonly charCode: number }[]>(
      context,
      `return window.keyEvents;`,
    );
    expect(keyLog.map((event) => event.type)).toEqual(expect.arrayContaining(["keydown", "keypress", "input", "keyup"]));
    expect(keyLog.find((event) => event.type === "keydown")?.key).toBe("x");
    expect(keyLog.find((event) => event.type === "keydown")?.keyCode).toBe(88);
    expect(keyLog.find((event) => event.type === "keypress")?.charCode).toBe(120);
    expect(keyLog.filter((event) => event.type !== "input").every((event) => !event.trusted)).toBe(true);

    await h().eval(
      context,
      `const input = document.getElementById("name");
       input.value = "abc";
       input.focus();
       input.setSelectionRange(3, 3);
       return true;`,
    );
    expect((await h().ask(context, { do: "press", document: view.document, key: "Backspace", shift: false })).ok).toBe(true);
    expect(await h().eval<string>(context, `return document.getElementById("name").value;`)).toBe("ab");
    expect((await h().ask(context, { do: "press", document: view.document, key: "ArrowLeft", shift: false })).ok).toBe(true);
    expect(await h().eval<number>(context, `return document.getElementById("name").selectionStart;`)).toBe(1);
    expect((await h().ask(context, { do: "press", document: view.document, key: "ArrowRight", shift: false })).ok).toBe(true);
    expect(await h().eval<number>(context, `return document.getElementById("name").selectionStart;`)).toBe(2);
    expect((await h().ask(context, { do: "press", document: view.document, key: "Home", shift: false })).ok).toBe(true);
    expect(await h().eval<number>(context, `return document.getElementById("name").selectionStart;`)).toBe(0);
    expect((await h().ask(context, { do: "press", document: view.document, key: "End", shift: false })).ok).toBe(true);
    expect(await h().eval<number>(context, `return document.getElementById("name").selectionStart;`)).toBe(2);
    expect((await h().ask(context, { do: "press", document: view.document, key: "ArrowLeft", shift: true })).ok).toBe(true);
    expect(await h().eval<{ start: number; end: number }>(context, `const i = document.getElementById("name"); return { start: i.selectionStart, end: i.selectionEnd };`))
      .toEqual({ start: 1, end: 2 });

    // Escape closes an open dialog.
    await h().eval(context, `const dialog = document.getElementById("dlg"); dialog.showModal(); document.getElementById("dlgbtn").focus(); return true;`);
    expect((await h().ask(context, { do: "press", document: view.document, key: "Escape", shift: false })).ok).toBe(true);
    expect(await h().eval<boolean>(context, `return document.getElementById("dlg").open;`)).toBe(false);
  });

  it("ignores page overrides of DOM methods, clicks and event constructors", async () => {
    const context = await h().open("/hostile");
    const view = await h().look(context);
    const button = view.nodes.find((node) => node.role === "button" && node.name === "Real button");
    const field = view.nodes.find((node) => node.role === "textbox" && node.name === "Name");
    expect(button).toBeDefined();
    expect(field).toMatchObject({ value: "safe" });
    if (button === undefined || field === undefined) return;

    const clicked = await h().ask(context, { do: "click", document: view.document, key: button.key, role: "button", name: "Real button" });
    expect(clicked.ok).toBe(true);
    const filled = await h().ask(context, { do: "fill", document: view.document, key: field.key, role: "textbox", name: "Name", text: "changed" });
    expect(filled.ok).toBe(true);
    const state = await h().eval<{ readonly clicks: number; readonly steered: boolean; readonly value: string }>(
      context,
      `return { clicks: window.clicks || 0, steered: window.steered === true, value: document.getElementById("field").value };`,
    );
    expect(state).toEqual({ clicks: 1, steered: false, value: "changed" });
  });

  it("looks at 1,000 elements in under 300 ms", async () => {
    const context = await h().open("/perf");
    const measured = await h().eval<{ readonly ms: number; readonly ok: boolean; readonly count: number }>(
      context,
      `const start = performance.now();
       const answer = await window.__ghostAsk({ do: "look" });
       const ms = performance.now() - start;
       return { ms, ok: answer.ok, count: answer.ok ? answer.result.nodes.length : 0 };`,
    );
    expect(measured.ok).toBe(true);
    expect(measured.count).toBeGreaterThanOrEqual(1000);
    expect(measured.ms).toBeLessThan(300);
  });
});
