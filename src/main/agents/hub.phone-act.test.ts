import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { executeAction } from "../actions/execute.js";
import { AgentHub, type PhoneActResult, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { MacroTrail } from "../macros/trail.js";
import { MacroStore, type MacroFiles } from "../macros/store.js";
import { buildMcpServer } from "../mcp/tools.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Name" resource-id="com.example:id/name" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][500,300]" />
<node index="1" text="Go" resource-id="com.example:id/go" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`;

const RISKY = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Buy now" resource-id="com.example:id/buy" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`;

class MemoryFiles implements MacroFiles {
  readonly entries = new Map<string, string>();
  list(): readonly string[] {
    return [...this.entries.keys()];
  }
  read(name: string): string | undefined {
    return this.entries.get(name);
  }
  write(name: string, content: string): void {
    this.entries.set(name, content);
  }
  remove(name: string): void {
    this.entries.delete(name);
  }
}

function setup(options: { xml?: string; answer?: (prompt: Extract<AgentsEvent, { kind: "permission" }>["prompt"]) => boolean; onInput?: (input: ScreenInput) => void } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const log: string[] = [];
  const startedApps: Array<{ readonly serial: string; readonly name: string }> = [];
  let xml = options.xml ?? DUMP;
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => {
      inputs.push(input);
      options.onInput?.(input);
    },
    startApp: (serial, name) => startedApps.push({ serial, name }),
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("uiautomator")) return Buffer.from(xml);
    return Buffer.from("");
  });
  const store = new MacroStore(new MemoryFiles());
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    reader: {
      read: async () => ({ xml, size: { width: 1080, height: 2400 }, events: 1 }),
      stop: async () => undefined,
      running: () => true,
    },
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.answer?.(event.prompt) ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: store,
    appNames: {
      names: () => ({ "com.example.notes": "Notes" }),
      want: async () => undefined,
    },
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    inputs,
    log,
    startedApps,
    setXml: (value: string) => {
      xml = value;
    },
  };
}

describe("phone_act through the hub", () => {
  it("does many steps in one call with cursors, a redacted log and the new screen", async () => {
    const fixture = setup();
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    fixture.log.length = 0;
    const result = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      serial: "SERIAL1",
      actions: [
        { do: "click", element: 2 },
        { do: "fill", element: 1, text: "Ada" },
        { do: "type", text: "more" },
        { do: "press", key: "back" },
        { do: "scroll", direction: "down" },
        { do: "open", what: "Notes" },
        { do: "wait_for", text: "Go", timeoutMs: 100 },
      ],
    })) as PhoneActResult;
    expect(result).toMatchObject({
      device: { serial: "SERIAL1" },
      steps: [
        { do: "click", outcome: "done" },
        { do: "fill", outcome: "done" },
        { do: "type", outcome: "done" },
        { do: "press", outcome: "done" },
        { do: "scroll", outcome: "done" },
        { do: "open", outcome: "done" },
        { do: "wait_for", outcome: "done" },
      ],
      notRun: 0,
      width: 576,
      height: 1280,
    });
    expect(result.ui_tree).toContain('2 "Go"');
    expect(fixture.inputs).toContainEqual({ kind: "text", text: "Ada" });
    expect(fixture.inputs).toContainEqual({ kind: "text", text: "more" });
    expect(fixture.inputs).toContainEqual({ kind: "key", keycode: 4, ctrl: false });
    expect(fixture.startedApps).toEqual([{ serial: "SERIAL1", name: "com.example.notes" }]);
    const kinds = fixture.events.flatMap((event) => (event.kind === "action" ? [event.action.kind] : []));
    expect(kinds).toEqual(expect.arrayContaining(["tap", "key", "text", "swipe", "launch"]));
    expect(fixture.log).toHaveLength(1);
    const entry = JSON.parse(fixture.log[0] ?? "{}") as { tool?: string; summary?: string; ok?: boolean };
    expect(entry).toMatchObject({ tool: "phone_act", ok: true });
    expect(entry.summary).toContain("fill 3 characters");
    expect(entry.summary).toContain("type 4 characters");
    expect(fixture.log.join("")).not.toContain("Ada");
    expect(fixture.log.join("")).not.toContain("more");
  });

  it("answers on MCP with the count, the reason and the screen now, and no picture", async () => {
    const fixture = setup();
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    fixture.setXml(RISKY);
    const server = buildMcpServer(fixture.agent, fixture.hub);
    const client = new Client({ name: "test", version: "1" });
    const [here, there] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(there), client.connect(here)]);
    try {
      const result = await client.callTool({
        name: "phone_act",
        arguments: {
          actions: [
            { do: "click", element: 1 },
            { do: "press", key: "back" },
          ],
        },
      });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = content
        .map((part) => (typeof part === "object" && part !== null && "type" in part && part.type === "text" && "text" in part ? String(part.text) : ""))
        .join("");
      expect(result.isError).toBe(true);
      expect(text).toMatch(/^0 of 2 done\.\n/);
      expect(text).toContain("no longer on the screen");
      expect(text).toContain("Elements on Pixel 8 (576x1280):");
      expect(text).toContain("Buy now");
      expect(content.some((part) => typeof part === "object" && part !== null && "type" in part && part.type === "image")).toBe(false);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("stops before a numbered element that is gone and returns the screen now", async () => {
    const fixture = setup();
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    fixture.setXml(RISKY);
    fixture.inputs.length = 0;
    const result = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [
        { do: "click", element: 1 },
        { do: "click", element: 1 },
      ],
    })) as PhoneActResult;
    expect(fixture.inputs).toEqual([]);
    expect(result).toMatchObject({
      steps: [
        { do: "click", outcome: "stale", message: expect.stringContaining("no longer on the screen") },
      ],
      notRun: 1,
    });
    expect(result.ui_tree).toContain("Buy now");
  });

  it("looks up later elements again on the screen as it changes", async () => {
    const first = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Next" resource-id="com.example:id/next" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`;
    const second = first.replace('text="Next" resource-id="com.example:id/next"', 'text="Done" resource-id="com.example:id/done"');
    const fixture = setup({ xml: first, onInput: (input) => {
      if (input.kind === "touch" && input.action === "down") fixture.setXml(second);
    } });
    const result = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [
        { do: "click", element: "Next" },
        { do: "click", element: "Done" },
      ],
    })) as PhoneActResult;
    expect(result.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(fixture.inputs.filter((input) => input.kind === "touch" && input.action === "down")).toHaveLength(2);
  });

  it("asks before a risky tap and stops on the first failure", async () => {
    const fixture = setup({ xml: RISKY, answer: (prompt) => prompt.tap === undefined });
    const result = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [
        { do: "click", element: "Buy now" },
        { do: "press", key: "back" },
      ],
    })) as PhoneActResult;
    expect(fixture.inputs).toEqual([]);
    expect(result).toMatchObject({
      steps: [{ do: "click", outcome: "refused", message: expect.stringContaining("said no") }],
      notRun: 1,
    });
    expect(
      fixture.events.some(
        (event) => event.kind === "permission" && event.prompt.capability === "control",
      ),
    ).toBe(true);
  });

  it("opens an address with Android's VIEW intent", async () => {
    const fixture = setup();
    const result = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [{ do: "open", address: "https://example.com/page" }],
    })) as PhoneActResult;
    expect(result.steps).toEqual([{ do: "open", outcome: "done" }]);
    expect(
      fixture.events.some((event) => event.kind === "action" && event.action.kind === "launch" && event.action.label?.includes("https://example.com/page") === true),
    ).toBe(true);
    const run = fixture.hub as unknown as { deps: { runAdb: ReturnType<typeof vi.fn> } };
    const calls = run.deps.runAdb.mock.calls.map((call: unknown[]) => call[0] as readonly string[]);
    expect(
      calls.some(
        (args) =>
          args.includes("android.intent.action.VIEW") &&
          args.some((arg) => arg.includes("https://example.com/page")),
      ),
    ).toBe(true);
  });

  it("records the trail for save_macro with last and keeps typed text out", async () => {
    const fixture = setup();
    const trail = new MacroTrail();
    fixture.hub.setMacroTrail(trail);
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [
        { do: "click", element: 2 },
        { do: "fill", element: 1, text: "Ada" },
        { do: "type", text: "more" },
        { do: "press", key: "enter" },
        { do: "scroll", direction: "up" },
      ],
    });
    const draft = await fixture.hub.lastMacroStepsFor(fixture.agent, "SERIAL1");
    expect(draft.steps.map((step) => step.kind)).toEqual(["launch_app", "tap", "fill", "type", "press", "scroll"]);
    expect(JSON.stringify(draft.steps)).not.toContain("Ada");
    expect(JSON.stringify(draft.steps)).not.toContain("more");
    const saved = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "save_macro", {
      name: "Saved from phone_act",
      last: { device: "SERIAL1" },
    });
    expect(saved).toMatchObject({ macro: { name: "Saved from phone_act" } });
  });
});
