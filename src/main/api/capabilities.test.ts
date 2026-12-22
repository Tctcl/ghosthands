import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import type { ScreenStartOptions } from "../screens.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { startMcpHttp } from "../mcp/http.js";
import { buildMcpServer } from "../mcp/tools.js";

const TOKEN = "gh_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const DISPLAY_DUMP = `
  Display 0:
    mDisplayId=0
    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, real 1080 x 2400, density 420}
  Display 1:
    mDisplayId=1
    mBaseDisplayInfo=DisplayInfo{"HDMI Screen", displayId 1, real 1920 x 1080, density 213}
`;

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

function setup() {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const log: string[] = [];
  const running = new Set<string>(["main"]);
  const optionsByDisplay = new Map<string, ScreenStartOptions>();
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("getprop")) return Buffer.from("33\n");
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("display")) return Buffer.from(DISPLAY_DUMP);
    if (args.includes("window")) {
      const typed = inputs.some((input) => input.kind === "hidText");
      return Buffer.from(typed ? "  isKeyguardShowing=false\n" : "  isKeyguardShowing=true\n");
    }
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: (_serial, display = "main") => running.has(display),
    size: (_serial, display = "main") => (running.has(display) ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async (_serial, _timeoutMs, display = "main") => {
      running.add(display);
    },
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
    start: (_serial, display = "main", options) => {
      running.add(display);
      if (options !== undefined) optionsByDisplay.set(display, options);
    },
    stop: (_serial, display = "main") => {
      running.delete(display);
    },
    isKeepingScreenOff: (_serial, display = "main") => optionsByDisplay.get(display)?.keepScreenOff === true,
    active: () =>
      [...running].map((display) => {
        const saved = optionsByDisplay.get(display);
        return {
          serial: "SERIAL1",
          display,
          running: true,
          ...(saved?.virtualDisplay === undefined ? {} : { virtualDisplay: saved.virtualDisplay }),
          ...(saved?.keepScreenOff === undefined ? {} : { keepScreenOff: saved.keepScreenOff }),
        };
      }),
  };
  const pins = new Map([["SERIAL1", "135790"]]);
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    pins: { has: (serial) => pins.has(serial), get: (serial) => pins.get(serial) },
  });
  return { hub, events, inputs, log, optionsByDisplay };
}

async function startApi(fixture: ReturnType<typeof setup>) {
  const port = await freePort();
  const server = await startMcpHttp({
    port,
    hub: fixture.hub,
    checkToken: (candidate) => candidate === TOKEN,
    openSession: (session, clientName) => {
      fixture.hub.openSession(session, clientName);
    },
    closeSession: (session) => fixture.hub.closeSession(session),
    buildServer: (session) => buildMcpServer(session, fixture.hub),
  });
  servers.push(stop(server));
  return { port, base: `http://127.0.0.1:${port}/api/v1` };
}

async function api(base: string, path: string, method = "GET", body?: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("display and unlock capabilities over the script API and MCP", () => {
  it("lists displays, starts a virtual display, keeps the screen off and unlocks without exposing the PIN", async () => {
    const fixture = setup();
    const { base, port } = await startApi(fixture);

    const displays = await api(base, "/displays?serial=SERIAL1");
    expect(displays.status).toBe(200);
    const displayBody = (await displays.json()) as { displays: unknown[]; screens: Array<{ display: string }> };
    expect(displayBody.displays).toHaveLength(2);
    expect(displayBody.screens.map((screen) => screen.display)).toContain("main");

    const virtual = await api(base, "/virtual-displays", "POST", {
      serial: "SERIAL1",
      width: 720,
      height: 1280,
      dpi: 240,
    });
    expect(virtual.status).toBe(200);
    expect(await virtual.json()).toMatchObject({
      screen: { display: "virtual-1", kind: "virtual", width: 720, height: 1280, dpi: 240 },
    });

    const started = await api(base, "/start-screen", "POST", { serial: "SERIAL1", keep_screen_off: true });
    expect(started.status).toBe(200);
    expect(fixture.optionsByDisplay.get("main")?.keepScreenOff).toBe(true);

    const unlocked = await api(base, "/unlock", "POST", { serial: "SERIAL1" });
    expect(unlocked.status).toBe(200);
    const unlockBody = await unlocked.json();
    expect(unlockBody).toMatchObject({ unlocked: true, message: "Unlocked with the saved PIN." });
    expect(JSON.stringify(unlockBody)).not.toContain("135790");
    expect(fixture.log.join("")).not.toContain("135790");
    expect(JSON.stringify(fixture.events)).not.toContain("135790");

    const client = new Client({ name: "capabilities-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
    });
    await client.connect(transport);
    const listed = await client.callTool({ name: "list_displays", arguments: { serial: "SERIAL1" } });
    expect(listed.isError).toBeUndefined();
    expect(JSON.stringify(listed.content)).toContain("virtual-1");
    const mcpUnlock = await client.callTool({ name: "unlock", arguments: { serial: "SERIAL1" } });
    expect(mcpUnlock.isError).toBeUndefined();
    expect(JSON.stringify(mcpUnlock.content)).toContain("Unlocked with the saved PIN.");
    expect(JSON.stringify(mcpUnlock.content)).not.toContain("135790");
    await transport.terminateSession();
    await client.close();
  });

  it("refuses malformed requests with 400", async () => {
    const fixture = setup();
    const { base } = await startApi(fixture);
    expect((await api(base, "/virtual-displays", "POST", { serial: "bad serial" })).status).toBe(400);
    expect((await api(base, "/start-screen", "POST", { serial: "SERIAL1", keep_screen_off: "yes" })).status).toBe(400);
    expect((await api(base, "/unlock", "POST", { serial: "SERIAL1", pin: "135790" })).status).toBe(400);
  });
});
