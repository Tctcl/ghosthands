import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { MacroDraft, MacroStep } from "../../shared/macros.js";
import { isUsersOwn, macroSchema } from "../../shared/macros.js";
import { runMacroInputSchema, saveMacroInputSchema } from "../../shared/actions/schemas.js";
import { ACTIONS } from "../../shared/actions/registry.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { executeAction } from "../actions/execute.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import { buildMcpServer } from "../mcp/tools.js";
import { MacroRuns } from "./runs.js";
import { MacroStore, type MacroFiles } from "./store.js";
import type { MacroTrail } from "./trail.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][500,500]" />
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

const EMPTY_DRAFT: MacroDraft = { devices: [], steps: [], choices: [], notes: [] };

function setup(options: { draft?: MacroDraft; trailCalls?: Array<{ device: string; options: unknown }> } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  });
  const store = new MacroStore(new MemoryFiles());
  const trailCalls = options.trailCalls ?? [];
  const trail = {
    lastMacroSteps: (device: string, callOptions?: { readonly agentId?: string }) => {
      trailCalls.push({ device, options: callOptions });
      return options.draft ?? EMPTY_DRAFT;
    },
  } as unknown as MacroTrail;
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    reader: {
      read: async () => ({ xml: DUMP, size: { width: 1080, height: 2400 }, events: 1 }),
      stop: async () => undefined,
      running: () => true,
    },
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: store,
  });
  hub.setMacroTrail(trail);
  const runs = new MacroRuns({
    macros: store,
    openDevice: async (choice, slot, actor, signal, agent) => {
      if (slot.kind !== "phone") throw new Error("Browsers and programs are not available in this build.");
      return hub.openPhoneMacroDevice(choice, slot, actor, signal, agent);
    },
    send: () => undefined,
  });
  hub.setMacroRuns(runs);
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, store, events, inputs, trailCalls, runs };
}

async function connected(hub: AgentHub, agent: AgentSession) {
  const server = buildMcpServer(agent, hub);
  const client = new Client({ name: "test", version: "1" });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(there), client.connect(here)]);
  return { client, server };
}

const said = (result: Awaited<ReturnType<Client["callTool"]>>): string => {
  const parts: readonly unknown[] = Array.isArray(result.content) ? result.content : [];
  return parts
    .map((part) => {
      if (typeof part !== "object" || part === null) return "";
      if ("type" in part && part.type === "text" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("");
};

const STEPS: readonly MacroStep[] = [{ kind: "wait", ms: 10 }];

describe("macro tools for agents", () => {
  it("writes the maker through one safe function and marks every agent change", async () => {
    const { hub, agent } = setup();
    const sneakyUser: AgentSession = { id: "sneaky-1", nickname: "user", slot: 3 };
    const sneakyYou: AgentSession = { id: "sneaky-2", nickname: "you", slot: 4 };
    const savedUser = (await executeAction({ hub, agent: sneakyUser }, "save_macro", {
      name: "By user name",
      steps: STEPS,
    })) as { readonly macro: { readonly createdBy: string } };
    expect(savedUser.macro.createdBy).toBe("agent user");
    const savedYou = (await executeAction({ hub, agent: sneakyYou }, "save_macro", {
      name: "By you name",
      steps: STEPS,
    })) as { readonly macro: { readonly createdBy: string } };
    expect(savedYou.macro.createdBy).toBe("agent you");
    const saved = (await executeAction({ hub, agent }, "save_macro", {
      name: "Agent macro",
      steps: STEPS,
      about: "Does a thing",
      devices: [{ id: "phone", kind: "phone" }],
    })) as { readonly macro: { readonly id: string; readonly createdBy: string; readonly about?: string } };
    expect(saved.macro.createdBy).toBe("claude-code");
    expect(saved.macro.about).toBe("Does a thing");

    const renamed = (await executeAction({ hub, agent }, "update_macro", {
      id: saved.macro.id,
      name: "Renamed",
    })) as { readonly macro: { readonly changedBy?: readonly string[] } };
    expect(renamed.macro.changedBy).toEqual(["claude-code"]);
    const userEdited = (await executeAction({ hub, agent: sneakyUser }, "update_macro", {
      id: saved.macro.id,
      about: "New about",
      devices: [{ id: "phone", kind: "phone" }],
    })) as { readonly macro: { readonly changedBy?: readonly string[] } };
    expect(userEdited.macro.changedBy).toEqual(["claude-code", "agent user"]);
    for (let index = 0; index < 25; index += 1) {
      await executeAction({ hub, agent }, "update_macro", { id: saved.macro.id, name: `Name ${index}` });
    }
    const list = hub.listMacros().find((item) => item.id === saved.macro.id);
    expect(list?.changedBy).toEqual(["claude-code", "agent user"]);

    const imported = (await executeAction({ hub, agent }, "import_macro", {
      ...macroSchema.parse({
        id: "imported-1",
        name: "Forged",
        createdBy: "user",
        changedBy: ["user"],
        steps: STEPS,
      }),
    })) as { readonly macro: { readonly createdBy: string; readonly changedBy?: readonly string[] } };
    expect(imported.macro.createdBy).toBe("claude-code");
    expect(imported.macro.changedBy).toBeUndefined();
  });

  it("saves from last steps with the agent id, shows words and blanks, and refuses a phone the agent may not use", async () => {
    const draft: MacroDraft = {
      devices: [{ id: "phone", kind: "phone" }],
      steps: [
        { kind: "fill", target: { role: "textbox", name: "Name" }, text: "{{name}}" },
        { kind: "tap", target: { role: "button", name: "Save" } },
      ],
      choices: [{ slot: "phone", device: "SERIAL1" }],
      notes: ["Your password was left out. It is a blank now."],
    };
    const trailCalls: Array<{ device: string; options: unknown }> = [];
    const { hub, agent } = setup({ draft, trailCalls });
    const saved = (await executeAction({ hub, agent }, "save_macro", {
      name: "From last",
      last: { device: "SERIAL1" },
    })) as { readonly macro: { readonly steps: readonly MacroStep[] }; readonly notes?: readonly string[] };
    expect(trailCalls).toEqual([{ device: "SERIAL1", options: { agentId: agent.id } }]);
    expect(saved.macro.steps).toHaveLength(2);
    expect(saved.notes).toEqual(["Your password was left out. It is a blank now."]);

    const { client, server } = await connected(hub, agent);
    try {
      const answer = said(
        await client.callTool({ name: "save_macro", arguments: { name: "From last 2", last: { device: "SERIAL1" } } }),
      );
      expect(answer).toContain('Write "{{name}}" into "Name".');
      expect(answer).toContain("Blanks: name.");
      hub.saveMacro("user", "Described", STEPS, {
        about: "Tells what it does",
        devices: [{ id: "phone", kind: "phone" }],
      });
      hub.saveMacro("user", "With blank", [{ kind: "type", text: "Hi {{who}}" }], {
        about: "Uses a blank",
        devices: [{ id: "phone", kind: "phone" }],
      });
      const listed = said(await client.callTool({ name: "list_macros", arguments: {} }));
      expect(listed).toContain("devices: phone (phone)");
      expect(listed).toContain("about: Uses a blank");
      expect(listed).toContain("blanks: who");
    } finally {
      await client.close();
      await server.close();
    }

    const limited = setup({ draft });
    limited.hub.setAgentPhones(limited.agent.nickname, ["OTHER"]);
    await expect(
      executeAction({ hub: limited.hub, agent: limited.agent }, "save_macro", {
        name: "Not allowed",
        last: { device: "SERIAL1" },
      }),
    ).rejects.toThrow(/isn't one you may use/);
  });

  it("saves the last steps in a browser as a macro for that website", async () => {
    const devices = [{ id: "browser", kind: "browser" as const, scope: "web:example.com" }];
    const draft: MacroDraft = {
      devices,
      steps: [{ kind: "open", what: "https://example.com/" }],
      choices: [{ slot: "browser", device: "browser-1" }],
      notes: [],
    };
    const { hub, agent } = setup({ draft });
    const saved = (await executeAction({ hub, agent }, "save_macro", {
      name: "Shop",
      last: { device: "browser-1" },
    })) as { readonly macro: { readonly devices: unknown } };
    expect(saved.macro.devices).toEqual(devices);
  });

  it("asks before risky steps of a macro that came from a file", () => {
    const { hub } = setup();
    const own = hub.saveMacro("user", "Mine", STEPS);
    expect(isUsersOwn(own)).toBe(true);
    const imported = hub.importMacro(own, { file: true });
    expect(imported.name).toBe("Mine");
    expect(isUsersOwn(imported)).toBe(false);
  });

  it("runs a macro with devices through MacroRuns, waits for the failed step and explains missing slots", async () => {
    const { hub, agent } = setup();
    hub.saveMacro("user", "Goal", [{ kind: "goal", goal: "do it", doneWhen: "Done" }]);
    const result = (await executeAction({ hub, agent }, "run_macro", {
      name: "Goal",
      devices: [{ slot: "phone", device: "SERIAL1" }],
    })) as {
      readonly macroName: string;
      readonly completed: boolean;
      readonly failedStep?: { readonly index: number; readonly kind: string; readonly error: string };
      readonly serial?: string;
    };
    expect(result.macroName).toBe("Goal");
    expect(result.completed).toBe(false);
    expect(result.failedStep).toEqual({
      index: 1,
      kind: "goal",
      error: "Ghosthands doesn't know a way to do this yet. Let an agent do it once.",
    });
    expect(result.serial).toBe("SERIAL1");

    hub.saveMacro("user", "Browser macro", [{ kind: "tap", target: { role: "button", name: "Buy" } }], {
      devices: [{ id: "shop", kind: "browser", scope: "web:shop.example" }],
    });
    await expect(
      executeAction({ hub, agent }, "run_macro", { name: "Browser macro" }),
    ).rejects.toThrow(/shop \(browser\).*devices: \[\{"slot":"shop","device":"new"\}\]/);
    expect(
      runMacroInputSchema.safeParse({
        name: "Browser macro",
        devices: [{ slot: "shop", device: "saved:work" }],
      }).success,
    ).toBe(true);
    expect(
      runMacroInputSchema.safeParse({
        name: "Browser macro",
        serial: "SERIAL1",
        devices: [{ slot: "shop", device: "new" }],
      }).success,
    ).toBe(false);
  });

  it("names the phone instead of its serial when a macro runs", async () => {
    const { hub, agent } = setup();
    hub.saveMacro("user", "Quick", [{ kind: "wait", ms: 10 }]);
    const { client, server } = await connected(hub, agent);
    try {
      const withDevices = said(
        await client.callTool({
          name: "run_macro",
          arguments: { name: "Quick", devices: [{ slot: "phone", device: "SERIAL1" }] },
        }),
      );
      expect(withDevices).toContain('Ran macro "Quick" on Pixel 8 (1 of 1 steps).');
      expect(withDevices).not.toContain("SERIAL1");
      const single = said(await client.callTool({ name: "run_macro", arguments: { name: "Quick" } }));
      expect(single).toContain('Ran macro "Quick" on Pixel 8 (1 of 1 steps).');
      expect(single).not.toContain("SERIAL1");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("rejects a wrong macro step and says which kinds and fields are right", async () => {
    const { hub, agent } = setup();
    const { client, server } = await connected(hub, agent);
    try {
      const wrongKind = await client.callTool({
        name: "save_macro",
        arguments: { name: "Bad", steps: [{ kind: "fly" }] },
      });
      const wrongKindText = said(wrongKind);
      expect(wrongKind.isError).toBe(true);
      expect(wrongKindText).toContain("steps[0].kind");
      expect(wrongKindText).toContain("'tap'");
      const wrongFields = await client.callTool({
        name: "save_macro",
        arguments: { name: "Bad", steps: [{ kind: "tap" }] },
      });
      expect(said(wrongFields)).toContain("Give a target or a position.");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("records desktop actions under the app id so the activity list can show the program's name", () => {
    const { hub, agent, events } = setup();
    hub.noteDesktop(agent, "app-1", "click button Add", true);
    const activity = events.filter((event) => event.kind === "activity").at(-1);
    expect(activity?.kind === "activity" ? activity.entry.serial : undefined).toBe("app-1");
  });

  it("keeps the save_macro schema with about, devices and last, and tells agents when to use last", () => {
    expect(
      saveMacroInputSchema.safeParse({
        name: "One",
        last: { device: "SERIAL1" },
        about: "About it",
        devices: [{ id: "phone", kind: "phone" }],
      }).success,
    ).toBe(true);
    expect(saveMacroInputSchema.safeParse({ name: "One" }).success).toBe(false);
    expect(saveMacroInputSchema.safeParse({ name: "One", steps: STEPS, last: { device: "SERIAL1" } }).success).toBe(false);
    const save = ACTIONS.find((action) => action.id === "save_macro");
    expect(save?.description).toContain("You did something that will be needed again: save it with last.");
  });
});
