import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { Macro, MacroRunResult } from "../../shared/macros.js";
import type { RescueProgress } from "../../shared/rescue.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type RescueControl, type ScreenControl } from "../agents/hub.js";
import { MacroStore } from "../macros/store.js";
import { startMcpHttp } from "../mcp/http.js";
import { buildMcpServer } from "../mcp/tools.js";

const TOKEN = "gh_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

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

function memoryMacros(): MacroStore {
  const files = new Map<string, string>();
  return new MacroStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => {
      files.set(name, content);
    },
    remove: (name) => {
      files.delete(name);
    },
  });
}

function setup(options: { answerUserClicks?: boolean; userClickWaitMs?: number } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const log: string[] = [];
  const pulls: Array<{ serial: string; folder: string; destination: string }> = [];
  let destination: string | undefined;
  let lastRehearsal: MacroRunResult | undefined;
  let now = Date.parse("2026-12-21T12:00:00Z");
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const rescue: RescueControl = {
    fastbootIdentify: async (serial) => ({
      ok: true,
      info: { serial: serial ?? "FASTBOOT1", product: "shiba", model: "Pixel 8" },
    }),
    fastbootReboot: async (serial) => ({ ok: true, message: `Rebooted ${serial}.` }),
    emulatorInfo: () => ({
      sdkFound: true,
      sdkRoot: "/sdk",
      images: [],
      recommendedApi: 34,
      missingImageCommand: 'sdkmanager "system-images;android-34;google_apis_playstore;x86_64"',
    }),
    emulatorCreate: async () => ({
      ok: true,
      avdName: "ghosthands_pixel",
      message: "Created ghosthands_pixel and started it.",
    }),
    listFolders: async () => ({
      ok: true,
      folders: [{ name: "DCIM", path: "/sdcard/DCIM", label: "Photos and videos (DCIM)" }],
    }),
    chooseFolder: async () => {
      destination = "/picked/phone";
      return { ok: true, path: destination };
    },
    pullFolder: async (serial, folder) => {
      if (destination === undefined) return { ok: false, folder, error: "Choose a PC folder before copying files." };
      pulls.push({ serial, folder, destination });
      return {
        ok: true,
        folder,
        filesPulled: 2,
        filesSkipped: 0,
        bytes: 2048,
        message: `Copied 2 files from /sdcard/${folder} to ${destination}/DCIM.`,
      };
    },
    speechInfo: () => ({ available: false, backend: "none", reason: "No speech backend." }),
    speak: async () => ({ ok: true, message: "Spoke the voice step on the PC." }),
    wifiPair: async (input) => ({
      ok: true,
      message: `Paired and connected to ${input.host}:${input.connectPort}.`,
      serial: `${input.host}:${input.connectPort}`,
    }),
    wifiConnect: async (input) => ({
      ok: true,
      message: `Connected to ${input.host}:${input.port}.`,
      serial: `${input.host}:${input.port}`,
    }),
    progress: (): RescueProgress => ({
      copy: { active: false, index: 0, total: 0, results: [] },
      rehearsal: {
        active: false,
        ...(lastRehearsal === undefined
          ? {}
          : {
              last: {
                macroName: lastRehearsal.macroName,
                ...(lastRehearsal.serial === undefined ? {} : { serial: lastRehearsal.serial }),
                completed: lastRehearsal.completed,
                stepsRun: lastRehearsal.stepsRun,
                totalSteps: lastRehearsal.totalSteps,
                at: new Date(now).toISOString(),
              },
            }),
      },
      emulator: { active: false },
    }),
    recordRehearsal: (result) => {
      lastRehearsal = result;
    },
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        if (event.prompt.needsUserClick === true && options.answerUserClicks === false) return;
        hub.answerPermission(event.prompt.id, true);
      }
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date(now),
    macros: memoryMacros(),
    rescue,
    ...(options.userClickWaitMs === undefined ? {} : { userClickWaitMs: options.userClickWaitMs }),
  });
  return {
    hub,
    events,
    inputs,
    log,
    pulls,
    advance: (ms: number) => {
      now += ms;
    },
  };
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

describe("rescue actions over the script API", () => {
  it("runs identify, twin, Wi-Fi pair and connect, folders, speech and progress", async () => {
    const fixture = setup();
    const { base } = await startApi(fixture);

    const identified = await api(base, "/rescue/fastboot-identify", "POST", {});
    expect(identified.status).toBe(200);
    expect(await identified.json()).toMatchObject({ ok: true, info: { model: "Pixel 8", product: "shiba" } });

    const twin = await api(base, "/rescue/emulator-create", "POST", { product: "shiba" });
    expect(await twin.json()).toMatchObject({ ok: true, avdName: "ghosthands_pixel" });

    const info = await api(base, "/rescue/emulator-info?product=shiba");
    expect(await info.json()).toMatchObject({ sdkFound: true, recommendedApi: 34 });

    const paired = await api(base, "/rescue/wifi-pair", "POST", {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(paired.status).toBe(200);
    expect(await paired.json()).toMatchObject({ ok: true, serial: "192.168.1.20:5555" });
    expect(
      fixture.events.some(
        (event) =>
          event.kind === "permission" &&
          event.prompt.needsUserClick === true &&
          event.prompt.requestTitle === "Pair over Wi-Fi",
      ),
    ).toBe(true);

    const connected = await api(base, "/rescue/wifi-connect", "POST", { host: "192.168.1.20", port: 5555 });
    expect(await connected.json()).toMatchObject({ ok: true, message: "Connected to 192.168.1.20:5555." });

    const folders = await api(base, "/rescue/folders?serial=SERIAL1");
    expect(await folders.json()).toMatchObject({ ok: true, folders: [{ name: "DCIM" }] });

    const speech = await api(base, "/rescue/speech-info");
    expect(await speech.json()).toMatchObject({ available: false, backend: "none" });

    const progress = await api(base, "/rescue/progress");
    expect(await progress.json()).toMatchObject({
      copy: { active: false, results: [] },
      rehearsal: { active: false },
      emulator: { active: false },
    });
  });

  it("copies files only into the folder the user picked, and rejects a PC path from the caller", async () => {
    const fixture = setup();
    const { base } = await startApi(fixture);

    const badPath = await api(base, "/rescue/pull-folder", "POST", {
      serial: "SERIAL1",
      folder: "DCIM",
      path: "C:\\Windows",
    });
    expect(badPath.status).toBe(400);

    const before = await api(base, "/rescue/pull-folder", "POST", { serial: "SERIAL1", folder: "DCIM" });
    expect(await before.json()).toMatchObject({ ok: false, error: "Choose a PC folder before copying files." });

    const chosen = await api(base, "/rescue/choose-folder", "POST", {});
    expect(await chosen.json()).toEqual({ ok: true, path: "/picked/phone" });
    expect(
      fixture.events.some(
        (event) =>
          event.kind === "permission" &&
          event.prompt.needsUserClick === true &&
          event.prompt.requestTitle === "Choose a PC folder for copies",
      ),
    ).toBe(true);

    const copied = await api(base, "/rescue/pull-folder", "POST", { serial: "SERIAL1", folder: "DCIM" });
    expect(copied.status).toBe(200);
    expect(await copied.json()).toMatchObject({ ok: true, filesPulled: 2 });
    expect(fixture.pulls).toEqual([{ serial: "SERIAL1", folder: "DCIM", destination: "/picked/phone" }]);
    expect(
      fixture.events.filter(
        (event) =>
          event.kind === "permission" &&
          event.prompt.needsUserClick === true &&
          event.prompt.requestTitle === "Copy files off the phone",
      ),
    ).toHaveLength(2);
  });

  it("records, runs, exports and reports a rehearsal", async () => {
    const fixture = setup();
    const { base } = await startApi(fixture);

    const recorded = await api(base, "/rescue/rehearsal/record", "POST", {
      name: "Dead screen rescue",
      steps: [{ kind: "wait", ms: 1 }],
    });
    expect(recorded.status).toBe(200);
    const recordBody = (await recorded.json()) as { macro: Macro };
    expect(recordBody.macro.name).toBe("Dead screen rescue");

    const run = await api(base, "/rescue/rehearsal/run", "POST", {
      name: "Dead screen rescue",
      serial: "SERIAL1",
    });
    expect(run.status).toBe(200);
    expect(await run.json()).toMatchObject({ macroName: "Dead screen rescue", completed: true, recorded: true });

    const progress = await api(base, "/rescue/progress");
    expect(await progress.json()).toMatchObject({
      rehearsal: { last: { macroName: "Dead screen rescue", completed: true, totalSteps: 1 } },
    });

    const exported = await api(base, "/rescue/rehearsal/export?name=Dead%20screen%20rescue");
    expect(exported.status).toBe(200);
    const exportBody = (await exported.json()) as { markdown: string; html: string };
    expect(exportBody.markdown).toContain("# Dead screen rescue");
    expect(exportBody.html).toContain("<ol>");
  });

  it("returns needs_user when the user does not click a one-shot action", async () => {
    const fixture = setup({ answerUserClicks: false, userClickWaitMs: 10 });
    const { base } = await startApi(fixture);
    const response = await api(base, "/rescue/wifi-pair", "POST", {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("needs_user") });
    expect(fixture.events.some((event) => event.kind === "permission" && event.prompt.needsUserClick === true)).toBe(true);
  });

  it("reports held by user over both API and MCP while the user acts", async () => {
    const fixture = setup();
    const { port, base } = await startApi(fixture);
    fixture.hub.noteUserInput("SERIAL1");

    const held = await api(base, "/tap", "POST", { x: 288, y: 640 });
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ error: expect.stringContaining("held by user") });

    const client = new Client({ name: "held-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
    });
    await client.connect(transport);
    const result = await client.callTool({ name: "tap", arguments: { serial: "SERIAL1", x: 288, y: 640 } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("held by user");

    const progress = await client.callTool({ name: "rescue_progress", arguments: {} });
    expect(progress.isError).toBeUndefined();
    expect(JSON.stringify(progress.content)).toContain("rehearsal");
    await transport.terminateSession();
    await client.close();
  });

  it("reports needs_user over MCP too", async () => {
    const fixture = setup({ answerUserClicks: false, userClickWaitMs: 10 });
    const { port } = await startApi(fixture);
    const client = new Client({ name: "needs-user-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
    });
    await client.connect(transport);
    const result = await client.callTool({
      name: "wifi_pair",
      arguments: { host: "192.168.1.20", pairingPort: 37099, code: "123456", connectPort: 5555 },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("needs_user");
    await transport.terminateSession();
    await client.close();
  });
});
