import { describe, expect, it } from "vitest";
import { macroSchema, type Macro } from "../../shared/macros.js";
import { parseUiDump } from "../ui-tree.js";
import { MacroRunner, type MacroHost, type MacroUiSnapshot } from "./runner.js";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,200][500,400]" />
</node></hierarchy>`;

const SNAPSHOT: MacroUiSnapshot = {
  nodes: parseUiDump(DUMP),
  device: { width: 1080, height: 2400 },
};

function macro(steps: Macro["steps"]): Macro {
  return macroSchema.parse({
    id: "m1",
    name: "Order coffee",
    createdBy: "user",
    steps,
  });
}

function setup(options: { snapshot?: MacroUiSnapshot | undefined; throwOnRead?: boolean; pauseOnCall?: number } = {}) {
  const calls: string[] = [];
  let assertCalls = 0;
  const host: MacroHost = {
    readUi: async () => {
      calls.push("readUi");
      if (options.throwOnRead === true) throw new Error("uiautomator failed");
      return options.snapshot;
    },
    tap: async (point) => {
      calls.push(`tap ${point.x.toFixed(4)},${point.y.toFixed(4)}`);
    },
    swipe: async (from, to, durationMs) => {
      calls.push(`swipe ${from.x.toFixed(4)},${from.y.toFixed(4)} -> ${to.x.toFixed(4)},${to.y.toFixed(4)} ${durationMs}ms`);
    },
    typeText: async (text) => {
      calls.push(`type ${text}`);
    },
    pressKey: async (key, modifiers) => {
      const held = modifiers === undefined ? "" : ` [${Object.entries(modifiers).filter(([, on]) => on === true).map(([name]) => name).join("+")}]`;
      calls.push(`key ${key}${held}`);
    },
    checkCheckpoint: async (text) => {
      calls.push(`check ${text}`);
    },
    speak: async (text) => {
      calls.push(`say ${text}`);
    },
    launchApp: async (packageName) => {
      calls.push(`launch ${packageName}`);
    },
    sleep: async (ms) => {
      calls.push(`wait ${ms}`);
    },
    assertRunning: () => {
      assertCalls += 1;
      if (options.pauseOnCall !== undefined && assertCalls >= options.pauseOnCall) {
        throw new Error("The user paused all agents in Ghosthands. Wait until they resume.");
      }
    },
  };
  return { runner: new MacroRunner(host), calls };
}

describe("MacroRunner", () => {
  it("runs every step kind in order with parameters filled in", async () => {
    const { runner, calls } = setup();
    const result = await runner.run(
      macro([
        { kind: "launch_app", package: "com.example.coffee" },
        { kind: "tap", position: { x: 0.1, y: 0.2 } },
        { kind: "swipe", from: { x: 0.5, y: 0.8 }, to: { x: 0.5, y: 0.3 }, durationMs: 250 },
        { kind: "type", text: "latte {{size}}" },
        { kind: "key", key: "enter" },
        { kind: "wait", ms: 500 },
      ]),
      { size: "large" },
    );
    expect(result).toEqual({
      macroId: "m1",
      macroName: "Order coffee",
      completed: true,
      stepsRun: 6,
      totalSteps: 6,
    });
    expect(calls).toEqual([
      "launch com.example.coffee",
      "tap 0.1000,0.2000",
      "swipe 0.5000,0.8000 -> 0.5000,0.3000 250ms",
      "type latte large",
      "key enter",
      "wait 500",
    ]);
  });

  it("uses a matched target's centre instead of the stored fallback position", async () => {
    const { runner, calls } = setup({ snapshot: SNAPSHOT });
    const result = await runner.run(
      macro([
        { kind: "tap", target: { resourceId: "com.example:id/search" }, position: { x: 0.9, y: 0.9 } },
        {
          kind: "swipe",
          target: { text: "Search" },
          from: { x: 0.9, y: 0.9 },
          to: { x: 0.5, y: 0.1 },
          durationMs: 300,
        },
      ]),
    );
    expect(result.completed).toBe(true);
    // Search bounds [100,200][500,400] -> centre (300, 300) -> (0.2778, 0.125).
    expect(calls).toEqual([
      "readUi",
      "tap 0.2778,0.1250",
      "readUi",
      "swipe 0.2778,0.1250 -> 0.5000,0.1000 300ms",
    ]);
  });

  it("falls back to the stored position when the target is missing or the tree fails and fallback is allowed", async () => {
    const allowPositionFallback = true;
    const missing = setup({ snapshot: SNAPSHOT });
    await missing.runner.run(
      macro([{ kind: "tap", target: { text: "Not there" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback }]),
    );
    expect(missing.calls).toEqual(["readUi", "tap 0.4000,0.6000"]);

    const noTree = setup({ snapshot: undefined });
    await noTree.runner.run(
      macro([{ kind: "tap", target: { text: "Search" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback }]),
    );
    expect(noTree.calls).toEqual(["readUi", "tap 0.4000,0.6000"]);

    const failedRead = setup({ throwOnRead: true });
    await failedRead.runner.run(
      macro([{ kind: "tap", target: { text: "Search" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback }]),
    );
    expect(failedRead.calls).toEqual(["readUi", "tap 0.4000,0.6000"]);
  });

  it("stops at the first failing step and reports which one failed", async () => {
    const { runner, calls } = setup();
    const result = await runner.run(
      macro([
        { kind: "tap", position: { x: 0.1, y: 0.1 } },
        { kind: "type", text: "hello {{who}}" },
        { kind: "key", key: "home" },
      ]),
      {},
    );
    expect(result).toMatchObject({
      completed: false,
      stepsRun: 1,
      totalSteps: 3,
      failedStep: { index: 2, kind: "type", error: "Missing parameter who. Pass who in params." },
    });
    expect(calls).toEqual(["tap 0.1000,0.1000"]);
    expect("failedStep" in result).toBe(true);
  });

  it("runs checkpoint, voice and modified key steps in order", async () => {
    const { runner, calls } = setup();
    const result = await runner.run(
      macro([
        { kind: "key", key: "right", modifiers: { alt: true } },
        { kind: "voice", text: "Hey Google, open developer options" },
        { kind: "checkpoint", text: "Developer options" },
      ]),
    );
    expect(result.completed).toBe(true);
    expect(calls).toEqual([
      "key right [alt]",
      "say Hey Google, open developer options",
      "check Developer options",
    ]);
  });

  it("fails a checkpoint as the step that failed when the text is not there", async () => {
    const calls: string[] = [];
    const host: MacroHost = {
      readUi: async () => undefined,
      tap: async () => undefined,
      swipe: async () => undefined,
      typeText: async () => undefined,
      pressKey: async () => undefined,
      checkCheckpoint: async (text) => {
        calls.push(`check ${text}`);
        throw new Error(`Checkpoint failed: "${text}" is not visible on the screen.`);
      },
      launchApp: async () => undefined,
      sleep: async () => undefined,
      assertRunning: () => undefined,
    };
    const result = await new MacroRunner(host).run(macro([{ kind: "checkpoint", text: "Developer options" }]));
    expect(result.completed).toBe(false);
    expect(result.failedStep).toMatchObject({ index: 1, kind: "checkpoint" });
    expect(calls).toEqual(["check Developer options"]);
  });

  it("checks pause before each step and stops the run", async () => {
    const { runner, calls } = setup({ pauseOnCall: 2 });
    await expect(
      runner.run(
        macro([
          { kind: "tap", position: { x: 0.1, y: 0.1 } },
          { kind: "key", key: "home" },
        ]),
      ),
    ).rejects.toThrow(/paused/);
    expect(calls).toEqual(["tap 0.1000,0.1000"]);
  });
});
