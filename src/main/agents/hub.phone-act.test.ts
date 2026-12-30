import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { WaysStore } from "../adapters/ways.js";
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

const FOCUSED_PASSWORD = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="com.example:id/password" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="true" password="true" scrollable="false" bounds="[100,100][900,200]" />
</node></hierarchy>`;

const WAY_HOME = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Open note" resource-id="com.example:id/open" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,500][900,600]" />
</node></hierarchy>`;

const WAY_FIELD = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Write note" resource-id="com.example:id/title" class="android.widget.TextView" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[100,300][900,380]" />
<node index="1" text="" resource-id="com.example:id/note_field" class="android.widget.EditText" package="com.example" content-desc="Note" clickable="true" enabled="true" focused="true" scrollable="false" bounds="[100,700][900,800]" />
</node></hierarchy>`;

const WAY_DONE = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Done" resource-id="com.example:id/done" class="android.widget.TextView" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[100,300][900,380]" />
</node></hierarchy>`;

const WAITING = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Waiting" resource-id="com.example:id/wait" class="android.widget.TextView" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[100,300][900,380]" />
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

function setup(options: {
  xml?: string;
  answer?: (prompt: Extract<AgentsEvent, { kind: "permission" }>["prompt"]) => boolean;
  onInput?: (input: ScreenInput) => void;
  sleep?: (ms: number) => Promise<void>;
} = {}) {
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
  const ways = new WaysStore(new MemoryFiles());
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
    sleep: options.sleep ?? (async () => undefined),
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: store,
    ways,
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
    ways,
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
    expect(entry.summary).toBe(
      'tapped the button "Go", typed 3 characters in the textbox "Name", typed 4 characters, pressed back, scrolled down a page, opened Notes, waited for text',
    );
    expect(fixture.log.join("")).not.toContain("Ada");
    expect(fixture.log.join("")).not.toContain("more");
    const labels = fixture.events.flatMap((event) => (event.kind === "action" && event.action.label !== undefined ? [event.action.label] : []));
    expect(labels.some((label) => label.includes("phone_act"))).toBe(false);
    expect(labels).toContain("typing 3 characters");
    expect(labels).toContain("typing 4 characters");
    expect(labels).toContain("back");
    expect(labels).toContain("com.example.notes");
  });

  it("names buttons tapped one after another without repeating itself", async () => {
    const fixture = setup();
    await fixture.hub.phoneAct(fixture.agent, "SERIAL1", [
      { do: "click", element: "Go" },
      { do: "click", element: "Go" },
      { do: "press", key: "back" },
      { do: "click", element: "Go" },
    ]);
    const entry = JSON.parse(fixture.log[0] ?? "{}") as { summary?: string };
    expect(entry.summary).toBe('tapped the button "Go", "Go", pressed back, tapped the button "Go"');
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

  it("reads the focused field before typing, like type_text, and marks an unknown field", async () => {
    const password = setup({ xml: FOCUSED_PASSWORD });
    const passwordTrail = new MacroTrail();
    password.hub.setMacroTrail(passwordTrail);
    await executeAction({ hub: password.hub, agent: password.agent }, "phone_act", {
      actions: [{ do: "type", text: "s3cret" }],
    });
    const passwordDraft = await password.hub.lastMacroStepsFor(password.agent, "SERIAL1");
    expect(passwordDraft.steps.find((step) => step.kind === "type")).toEqual({ kind: "type", text: "{{password}}" });
    expect(passwordDraft.notes).toContain("Your password was left out. It is a blank now.");
    expect(JSON.stringify(passwordDraft)).not.toContain("s3cret");

    const unknown = setup({ xml: RISKY });
    const unknownTrail = new MacroTrail();
    unknown.hub.setMacroTrail(unknownTrail);
    await executeAction({ hub: unknown.hub, agent: unknown.agent }, "phone_act", {
      actions: [{ do: "type", text: "hunter2" }],
    });
    const unknownDraft = await unknown.hub.lastMacroStepsFor(unknown.agent, "SERIAL1");
    expect(unknownDraft.steps.find((step) => step.kind === "type")).toEqual({ kind: "type", text: "{{password}}" });
    expect(unknownDraft.notes).toContain("Typing in an unknown field was left out. It is a blank now.");
    expect(JSON.stringify(unknownDraft)).not.toContain("hunter2");

    const single = setup({ xml: RISKY });
    const singleTrail = new MacroTrail();
    single.hub.setMacroTrail(singleTrail);
    await single.hub.typeText(single.agent, "SERIAL1", "single");
    const singleDraft = await single.hub.lastMacroStepsFor(single.agent, "SERIAL1");
    expect(singleDraft.steps.find((step) => step.kind === "type")).toEqual({ kind: "type", text: "{{password}}" });
    expect(singleDraft.notes).toContain("Typing in an unknown field was left out. It is a blank now.");
    expect(JSON.stringify(singleDraft)).not.toContain("single");
  });

  it("refuses a link on another screen for phone_act and macros", async () => {
    const fixture = setup();
    const acted = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      display: "room-1",
      actions: [{ do: "open", address: "https://example.com/page" }],
    })) as PhoneActResult;
    expect(acted.steps[0]).toMatchObject({
      do: "open",
      outcome: "refused",
      message: expect.stringContaining("Links can only open on the main screen"),
    });

    fixture.hub.saveMacro("user", "Link", [{ kind: "open", what: "https://example.com/page" }]);
    const macro = await fixture.hub.runMacroAsUser("SERIAL1", "Link", {}, "room-1");
    expect(macro.completed).toBe(false);
    expect(macro.failedStep?.error).toContain("Links can only open on the main screen");

    const run = fixture.hub as unknown as { deps: { runAdb: ReturnType<typeof vi.fn> } };
    const calls = run.deps.runAdb.mock.calls.map((call: unknown[]) => call[0] as readonly string[]);
    expect(calls.some((args) => args.includes("android.intent.action.VIEW"))).toBe(false);
  });

  it("releases the screen lock while it waits for text", async () => {
    let gateResolve: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      gateResolve = resolve;
    });
    let startedResolve: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    let firstSleep = true;
    let fixture: ReturnType<typeof setup> | undefined;
    fixture = setup({
      xml: WAITING,
      sleep: async () => {
        if (!firstSleep) return;
        firstSleep = false;
        startedResolve();
        await gate;
      },
      onInput: (input) => {
        if (input.kind === "key" && input.keycode === 3) fixture?.setXml(WAITING.replace('text="Waiting"', 'text="Done"'));
      },
    });
    fixture.hub.saveMacro("user", "Reveal", [{ kind: "press", key: "home" }]);
    const pending = executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [{ do: "wait_for", text: "Done", timeoutMs: 5000 }],
    });
    await started;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const other = fixture.hub.runMacroAsUser("SERIAL1", "Reveal").then(() => true);
    const allowed = await Promise.race([
      other,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 100);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (!allowed) {
      fixture.setXml(WAITING.replace('text="Waiting"', 'text="Done"'));
      gateResolve();
      await Promise.allSettled([other, pending]);
    } else {
      gateResolve();
    }
    expect(allowed).toBe(true);
    const result = (await pending) as PhoneActResult;
    expect(result.steps).toEqual([{ do: "wait_for", outcome: "done" }]);
  });

  it("records the steps of a learned way and marks unsupported steps unlearnable", async () => {
    let fixture: ReturnType<typeof setup> | undefined;
    fixture = setup({
      xml: WAY_HOME,
      onInput: (input) => {
        if (input.kind === "touch" && input.action === "down") fixture?.setXml(WAY_FIELD);
        if (input.kind === "text") fixture?.setXml(WAY_DONE);
      },
    });
    const goal = { goal: "write a note", done_when: { text: "Done" }, values: { note: "hello" } };
    expect(
      (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "achieve", goal)) as { state?: string },
    ).toMatchObject({ state: "do_it" });
    await executeAction({ hub: fixture.hub, agent: fixture.agent }, "phone_act", {
      actions: [
        { do: "click", element: "Open note" },
        { do: "type", text: "hello" },
      ],
    });
    expect(
      (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "achieve", goal)) as { learned?: boolean },
    ).toMatchObject({ state: "done", learned: true, steps: 2 });
    expect(fixture.ways.list()[0]?.steps.map((step) => step.kind)).toEqual(["tap", "type"]);

    const unsupported = setup({ xml: WAY_HOME });
    expect(
      (await executeAction({ hub: unsupported.hub, agent: unsupported.agent }, "achieve", goal)) as { state?: string },
    ).toMatchObject({ state: "do_it" });
    await executeAction({ hub: unsupported.hub, agent: unsupported.agent }, "phone_act", {
      actions: [{ do: "scroll", direction: "down" }],
    });
    unsupported.setXml(WAY_DONE);
    const finished = (await executeAction({ hub: unsupported.hub, agent: unsupported.agent }, "achieve", goal)) as {
      learned?: boolean;
      reason?: string;
    };
    expect(finished).toMatchObject({ state: "done", learned: false });
    expect(finished.reason).toContain("scrolled");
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
