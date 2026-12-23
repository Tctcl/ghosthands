import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { tokensEqual } from "../agents/tokens.js";
import { startMcpHttp } from "../mcp/http.js";
import { buildMcpServer } from "../mcp/tools.js";

const TOKEN = "gh_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>UI hierchary dumped to: /dev/tty
`;
const WINDOW_DUMP = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  mCurrentFocus=Window{abc123 u0 com.example.app/com.example.app.MainActivity}
  mFocusedApp=ActivityRecord{def456 u0 com.example.app/.MainActivity t42}
  isKeyguardShowing=false
`;
const PACKAGES = "package:com.example.alpha\npackage:com.example.beta\n";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address() as AddressInfo;
      probe.close(() => resolve(address.port));
    });
  });
}

const servers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

function stop(server: { close(callback: () => void): void }): () => Promise<void> {
  return () => new Promise<void>((resolve) => server.close(() => resolve()));
}

function setup(options: { allow?: boolean; devices?: string; apkStat?: (path: string) => { readonly isFile: boolean; readonly size: number } | undefined } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const clips: Array<{ readonly serial: string; readonly text: string; readonly display: string | undefined }> = [];
  const log: string[] = [];
  const sleeps: number[] = [];
  let clipboardText = "phone copy";
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(options.devices ?? DEVICES);
    if (args.includes("uiautomator")) return Buffer.from(DUMP);
    if (args.includes("install")) return Buffer.from("Success\n");
    if (args.includes("pidof")) return Buffer.from("123\n");
    if (args.includes("logcat")) return Buffer.from("line one\nline two\n");
    if (args.includes("pm") && args.includes("clear")) return Buffer.from("Success\n");
    if (args.includes("pm")) return Buffer.from(PACKAGES);
    const service = args[4];
    if (service === "window") return Buffer.from(WINDOW_DUMP);
    if (service === "input_method") return Buffer.from("  mInputShown=true\n");
    if (service === "power") return Buffer.from("  mWakefulness=Awake\n");
    if (service === "input") return Buffer.from("  SurfaceOrientation: 0\n");
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: vi.fn<(serial: string, name: string) => void>(),
    wake: () => undefined,
    pasteText: () => undefined,
    getClipboard: async () => clipboardText,
    setClipboard: (serial, text, display) => {
      clips.push({ serial, text, display });
      clipboardText = text;
    },
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...(options.apkStat === undefined ? {} : { apkStat: options.apkStat }),
  });
  return { hub, events, inputs, clips, log, sleeps, runAdb, screens };
}

async function startApi(fixture: ReturnType<typeof setup>) {
  const port = await freePort();
  const server = await startMcpHttp({
    port,
    hub: fixture.hub,
    checkToken: (candidate) => tokensEqual(candidate, TOKEN),
    openSession: (session, clientName) => {
      fixture.hub.openSession(session, clientName);
    },
    closeSession: (session) => fixture.hub.closeSession(session),
    buildServer: (session) => buildMcpServer(session, fixture.hub),
  });
  servers.push(stop(server));
  return `http://127.0.0.1:${port}/api/v1`;
}

function apiFetch(base: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${TOKEN}`);
  if (init.body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(`${base}${path}`, { ...init, headers });
}

function postJson(base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return apiFetch(base, path, { method: "POST", body: JSON.stringify(body), headers });
}

describe("script API auth and routing", () => {
  it("uses the same token, origin and JSON error rules as MCP", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const missing = await fetch(`${base}/devices`);
    expect(missing.status).toBe(401);
    expect(await missing.json()).toMatchObject({ error: expect.stringContaining("Missing agent token") });

    const wrong = await apiFetch(base, "/devices", { headers: { Authorization: "Bearer wrong" } });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ error: expect.stringContaining("token is not valid") });

    const browser = await apiFetch(base, "/devices", { headers: { Origin: "https://example.com" } });
    expect(browser.status).toBe(403);
    expect(await browser.json()).toMatchObject({ error: expect.stringContaining("web pages") });

    const unknown = await apiFetch(base, "/nope");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "Not found. The script API is under /api/v1/." });

    const wrongMethod = await postJson(base, "/devices", {});
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("GET");
    expect(await wrongMethod.json()).toMatchObject({ error: expect.stringContaining("Method not allowed") });
  });

  it("rejects malformed bodies and queries with 400 JSON", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const malformed = await apiFetch(base, "/tap", { method: "POST", body: "{" });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: "The request body is not JSON." });

    const missing = await postJson(base, "/tap", { x: 10 });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: expect.stringContaining("y:") });

    const unknownField = await postJson(base, "/tap", { x: 10, y: 10, extra: true });
    expect(unknownField.status).toBe(400);

    const badSerial = await apiFetch(base, "/screenshot?serial=has%20space");
    expect(badSerial.status).toBe(400);
    expect(await badSerial.json()).toMatchObject({ error: expect.stringContaining("serial") });

    const halfPoint = await postJson(base, "/scroll", { direction: "down", amount: "small", x: 10 });
    expect(halfPoint.status).toBe(400);
    expect(await halfPoint.json()).toMatchObject({ error: expect.stringContaining("both x and y") });
  });
});

describe("script API read endpoints", () => {
  it("lists devices and keeps one identity per caller name", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const first = await apiFetch(base, "/devices");
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ devices: [{ serial: "SERIAL1", state: "device", model: "Pixel_8" }] });
    expect(fixture.hub.state().connected).toEqual([{ nickname: "script", slot: 1 }]);

    const named = await apiFetch(base, "/devices", { headers: { "X-Ghosthands-Agent": "Nightly Job" } });
    expect(named.status).toBe(200);
    expect(fixture.hub.state().connected).toEqual([
      { nickname: "script", slot: 1 },
      { nickname: "nightly-job", slot: 2 },
    ]);

    const again = await apiFetch(base, "/devices", { headers: { "X-Ghosthands-Agent": "Nightly Job" } });
    expect(again.status).toBe(200);
    expect(fixture.hub.state().connected).toEqual([
      { nickname: "script", slot: 1 },
      { nickname: "nightly-job", slot: 2 },
    ]);
  });

  it("returns a screenshot as image/jpeg with the screen size headers", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const response = await apiFetch(base, "/screenshot?serial=SERIAL1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("x-screen-width")).toBe("576");
    expect(response.headers.get("x-screen-height")).toBe("1280");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes)).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(JSON.parse(fixture.log[0] ?? "{}")).toMatchObject({ tool: "screenshot", ok: true });
  });

  it("returns ui-tree elements with the same numbers and centres as MCP", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const response = await apiFetch(base, "/ui-tree");
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      device: { serial: "SERIAL1", state: "device" },
      width: 576,
      height: 1280,
      elements: [
        {
          index: 1,
          text: "Sign in",
          desc: "",
          id: "com.example:id/login",
          class: "android.widget.Button",
          center: { x: 288, y: 640 },
          flags: ["clickable"],
        },
      ],
    });

    const tapped = await postJson(base, "/tap-element", { index: 1 }, { "X-Ghosthands-Agent": "script" });
    expect(tapped.status).toBe(200);
    expect(fixture.inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
  });

  it("returns screen state and packages", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const state = await apiFetch(base, "/screen-state");
    expect(state.status).toBe(200);
    expect(await state.json()).toEqual({
      app: "com.example.app",
      activity: "com.example.app.MainActivity",
      keyboardShown: true,
      wakefulness: "Awake",
      locked: false,
      orientation: "portrait",
      secure: undefined,
    });

    const packages = await apiFetch(base, "/packages");
    expect(packages.status).toBe(200);
    expect(await packages.json()).toEqual({
      device: { serial: "SERIAL1", state: "device", model: "Pixel_8" },
      packages: ["com.example.alpha", "com.example.beta"],
    });
    expect(fixture.runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "pm", "list", "packages", "-3"]);

    fixture.runAdb.mockClear();
    const all = await apiFetch(base, "/packages?third_party_only=false");
    expect(all.status).toBe(200);
    expect(fixture.runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "pm", "list", "packages"]);
  });
});

describe("script API action endpoints", () => {
  it("runs every action through the hub, with pointers, locks, wake and the action log", async () => {
    const fixture = setup();
    const base = await startApi(fixture);
    const header = { "X-Ghosthands-Agent": "cron-job" };

    expect((await postJson(base, "/tap", { x: 288, y: 640 }, header)).status).toBe(200);
    expect((await postJson(base, "/long-press", { x: 288, y: 640, duration_ms: 700 }, header)).status).toBe(200);
    expect((await postJson(base, "/swipe", { x1: 288, y1: 600, x2: 288, y2: 200, duration_ms: 64 }, header)).status).toBe(200);
    expect((await postJson(base, "/scroll", { direction: "down", amount: "small" }, header)).status).toBe(200);
    expect((await postJson(base, "/type-text", { text: "hello" }, header)).status).toBe(200);
    expect((await postJson(base, "/clear-text", {}, header)).status).toBe(200);
    expect((await postJson(base, "/key", { key: "back" }, header)).status).toBe(200);
    expect((await postJson(base, "/launch-app", { package: "com.example.app" }, header)).status).toBe(200);
    expect((await postJson(base, "/open-uri", { uri: "https://example.com" }, header)).status).toBe(200);
    expect((await postJson(base, "/open-settings", { page: "WIFI_SETTINGS" }, header)).status).toBe(200);

    expect(fixture.screens.startApp).toHaveBeenCalledWith("SERIAL1", "com.example.app");
    expect(fixture.inputs.some((input) => input.kind === "text" && input.text === "hello")).toBe(true);
    expect(fixture.inputs.some((input) => input.kind === "key" && input.keycode === 4)).toBe(true);
    expect(fixture.log).toHaveLength(10);
    expect(fixture.log.every((line) => JSON.parse(line).agentName === "cron-job")).toBe(true);
    expect(fixture.log.join("")).not.toContain("hello");
    // All turns for the same caller reuse one identity and ask for permission once.
    expect(fixture.events.filter((event) => event.kind === "permission")).toHaveLength(1);
    expect(fixture.hub.state().connected).toEqual([{ nickname: "cron-job", slot: 1 }]);
  });

  it("appends a settled ui_tree when then_ui_tree is true", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const response = await postJson(base, "/tap", { x: 288, y: 640, then_ui_tree: true });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { device: { serial: string }; ui_tree: string };
    expect(body.device.serial).toBe("SERIAL1");
    expect(body.ui_tree).toContain('1. Button "Sign in"');
    expect(fixture.sleeps).toContain(400);
  });

  it("returns 409 while paused and when the user denies, and 500 for other hub errors", async () => {
    const fixture = setup();
    const base = await startApi(fixture);
    fixture.hub.setPaused(true);
    const paused = await postJson(base, "/tap", { x: 288, y: 640 });
    expect(paused.status).toBe(409);
    expect(await paused.json()).toMatchObject({ error: expect.stringContaining("paused") });

    const deniedFixture = setup({ allow: false });
    const deniedBase = await startApi(deniedFixture);
    const denied = await postJson(deniedBase, "/tap", { x: 288, y: 640 });
    expect(denied.status).toBe(409);
    expect(await denied.json()).toMatchObject({ error: expect.stringContaining("did not allow") });

    const otherFixture = setup();
    const otherBase = await startApi(otherFixture);
    const outside = await postJson(otherBase, "/tap", { x: 600, y: 100 });
    expect(outside.status).toBe(500);
    expect(await outside.json()).toMatchObject({ error: expect.stringContaining("outside the screen") });
  });
});

describe("script API QA and clipboard endpoints", () => {
  it("finds and waits for elements, and taps a selector", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const found = await apiFetch(base, "/find-element?text=Sign%20in");
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({
      device: { serial: "SERIAL1" },
      width: 576,
      height: 1280,
      found: true,
      elements: [
        {
          text: "Sign in",
          id: "com.example:id/login",
          class: "android.widget.Button",
          bounds: { left: 53, top: 587, right: 523, bottom: 693 },
          center: { x: 288, y: 640 },
          flags: ["clickable"],
        },
      ],
    });

    expect((await apiFetch(base, "/find-element?class=Button")).status).toBe(200);
    const none = await apiFetch(base, "/find-element?text=Missing");
    expect(await none.json()).toMatchObject({ found: false, elements: [] });
    expect((await apiFetch(base, "/find-element")).status).toBe(400);

    const waited = await postJson(base, "/wait-for-element", { text: "Sign in", timeout_ms: 100 });
    expect(waited.status).toBe(200);
    expect(await waited.json()).toMatchObject({ found: true });
    const timedOut = await postJson(base, "/wait-for-element", { text: "Missing", timeout_ms: 100 });
    expect(await timedOut.json()).toMatchObject({ found: false, elements: [] });

    fixture.inputs.length = 0;
    const tapped = await postJson(base, "/tap-element", { text: "Sign in" });
    expect(tapped.status).toBe(200);
    expect(fixture.inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
  });

  it("installs APKs, clears app data and returns bounded logcat", async () => {
    const fixture = setup({ apkStat: (path) => (path === "/tmp/demo.apk" ? { isFile: true, size: 100 } : undefined) });
    const base = await startApi(fixture);

    const installed = await postJson(base, "/install-apk", { path: "/tmp/demo.apk" });
    expect(installed.status).toBe(200);
    expect(await installed.json()).toMatchObject({ device: { serial: "SERIAL1" } });
    expect(fixture.runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "install", "-r", "/tmp/demo.apk"], {
      timeoutMs: 120_000,
    });
    const badPath = await postJson(base, "/install-apk", { path: "relative.apk" });
    expect(badPath.status).toBe(500);
    expect(await badPath.json()).toMatchObject({ error: expect.stringContaining("full path") });

    const cleared = await postJson(base, "/clear-app-data", { package: "com.example.app" });
    expect(cleared.status).toBe(200);
    expect(fixture.runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "pm", "clear", "'com.example.app'"],
      {
        timeoutMs: 20_000,
      },
    );

    const logs = await apiFetch(base, "/logcat?lines=2");
    expect(logs.status).toBe(200);
    expect(await logs.json()).toMatchObject({ lines: ["line one", "line two"] });
    expect(fixture.runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "2"], {
      timeoutMs: 8000,
    });

    const filtered = await apiFetch(base, "/logcat?lines=5&tag=MyTag&package=com.example.app");
    expect(filtered.status).toBe(200);
    expect(fixture.runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "pidof", "'com.example.app'"],
      {
        timeoutMs: 4000,
      },
    );
    expect(fixture.runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "5", "-s", "MyTag:V", "--pid=123"],
      { timeoutMs: 8000 },
    );
    expect(fixture.log.map((line) => JSON.parse(line)).map((entry: { tool: string }) => entry.tool)).toEqual(
      expect.arrayContaining(["install_apk", "clear_app_data", "logcat"]),
    );
  });

  it("reads and sets the phone clipboard behind the clipboard permission", async () => {
    const fixture = setup();
    const base = await startApi(fixture);

    const got = await apiFetch(base, "/clipboard");
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({
      device: { serial: "SERIAL1", state: "device", model: "Pixel_8" },
      text: "phone copy",
    });
    expect(fixture.events.some((event) => event.kind === "permission" && event.prompt.capability === "clipboard")).toBe(
      true,
    );

    const set = await postJson(base, "/clipboard", { text: "new copy" });
    expect(set.status).toBe(200);
    expect(fixture.clips).toEqual([{ serial: "SERIAL1", text: "new copy", display: "main" }]);
    expect(fixture.log.join("")).not.toContain("new copy");
    expect(fixture.log.join("")).not.toContain("phone copy");
  });
});

describe("script API named tokens", () => {
  it("uses the token name and colour and ignores the caller header", async () => {
    const fixture = setup();
    const port = await freePort();
    const namedToken = "gh_named_abcdefghijklmnopqrstuvwxyz0123456789ABCDEF";
    const server = await startMcpHttp({
      port,
      hub: fixture.hub,
      checkToken: (candidate) =>
        candidate === namedToken ? { kind: "named", id: "token-1", name: "Nightly Check", slot: 3 } : false,
      openSession: (session, clientName) => {
        fixture.hub.openSession(session, clientName);
      },
      closeSession: (session) => fixture.hub.closeSession(session),
      buildServer: (session) => buildMcpServer(session, fixture.hub),
    });
    servers.push(stop(server));
    const base = `http://127.0.0.1:${port}/api/v1`;

    const devices = await fetch(`${base}/devices`, {
      headers: { Authorization: `Bearer ${namedToken}`, "X-Ghosthands-Agent": "spoofed-name" },
    });
    expect(devices.status).toBe(200);
    expect(fixture.hub.state().connected).toEqual([{ nickname: "nightly-check", slot: 3, verified: true }]);

    const tap = await fetch(`${base}/tap`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${namedToken}`,
        "X-Ghosthands-Agent": "spoofed-name",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ x: 288, y: 640 }),
    });
    expect(tap.status).toBe(200);
    expect(
      fixture.events.some(
        (event) =>
          event.kind === "permission" &&
          event.prompt.agentName === "nightly-check" &&
          event.prompt.slot === 3 &&
          event.prompt.verified === true,
      ),
    ).toBe(true);
    expect(fixture.log.map((line) => JSON.parse(line)).every((entry: { agentName: string; verified?: boolean }) => entry.agentName === "nightly-check" && entry.verified === true)).toBe(true);
  });
});
