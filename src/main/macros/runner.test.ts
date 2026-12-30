import { describe, expect, it } from "vitest";
import { macroSchema, type Macro, type NormalizedPoint } from "../../shared/macros.js";
import type { Size } from "../../shared/geometry.js";
import { parseUiDump, type UiNode } from "../ui-tree.js";
import { MacroStepError, type MacroDevice, type MacroElement, type MacroLook } from "./device.js";
import { MacroRunner } from "./runner.js";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,200][500,400]" />
</node></hierarchy>`;

interface Snapshot {
  readonly nodes: readonly UiNode[];
  readonly device: Size;
}

const SNAPSHOT: Snapshot = {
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

function lookFrom(snapshot: Snapshot): MacroLook {
  const elements: MacroElement[] = [];
  const texts: string[] = [];
  for (const [index, node] of snapshot.nodes.entries()) {
    if (!node.visibleToUser) continue;
    const { left, top, right, bottom } = node.bounds;
    if (right <= left || bottom <= top) continue;
    const name = node.text !== "" ? node.text : node.description;
    elements.push({
      ref: index + 1,
      role: node.clickable ? "button" : "view",
      name,
      resourceId: node.resourceId,
      text: node.text,
      desc: node.description,
      className: node.className,
      at: {
        x: (left + right) / 2 / snapshot.device.width,
        y: (top + bottom) / 2 / snapshot.device.height,
      },
    });
    texts.push(node.text, node.description);
  }
  return { state: "1", elements, text: texts.join("\n") };
}

function pointText(point: NormalizedPoint): string {
  return `${point.x.toFixed(4)},${point.y.toFixed(4)}`;
}

function setup(options: { snapshot?: Snapshot | undefined; throwOnRead?: boolean; pauseOnCall?: number } = {}) {
  const calls: string[] = [];
  let assertCalls = 0;
  let time = 0;
  const hasSnapshotOption = Object.hasOwn(options, "snapshot") || Object.hasOwn(options, "throwOnRead");
  const device: MacroDevice = {
    kind: "phone",
    name: "Pixel 8",
    look: async (): Promise<MacroLook> => {
      if (!hasSnapshotOption) {
        calls.push("check Developer options");
        return { state: "1", elements: [], text: "Developer options" };
      }
      calls.push("readUi");
      if (options.throwOnRead === true) throw new Error("uiautomator failed");
      if (options.snapshot === undefined) return { state: "1", elements: [], text: "" };
      return lookFrom(options.snapshot);
    },
    click: async (_look, element): Promise<void> => {
      if (element.at !== undefined) calls.push(`tap ${pointText(element.at)}`);
    },
    fill: async (_look, element, text): Promise<void> => {
      if (element.at !== undefined) calls.push(`tap ${pointText(element.at)}`);
      calls.push(`fill ${text}`);
    },
    select: async (_look, _element, option): Promise<void> => {
      calls.push(`select ${option}`);
    },
    press: async (key): Promise<void> => {
      calls.push(`press ${key}`);
    },
    scroll: async (direction, amount): Promise<void> => {
      calls.push(`scroll ${direction} ${amount}`);
    },
    open: async (what): Promise<void> => {
      calls.push(`launch ${what}`);
    },
    special: async (step): Promise<void> => {
      if (step.kind === "voice") calls.push(`say ${step.text}`);
      else calls.push(`special ${step.kind}`);
    },
    touch: {
      tap: async (point): Promise<void> => {
        calls.push(`tap ${pointText(point)}`);
      },
      swipe: async (from, to, durationMs): Promise<void> => {
        calls.push(`swipe ${pointText(from)} -> ${pointText(to)} ${durationMs}ms`);
      },
      type: async (text): Promise<void> => {
        calls.push(`type ${text}`);
      },
      key: async (key, modifiers): Promise<void> => {
        const held =
          modifiers === undefined
            ? ""
            : ` [${Object.entries(modifiers)
                .filter(([, on]) => on === true)
                .map(([name]) => name)
                .join("+")}]`;
        calls.push(`key ${key}${held}`);
      },
      game: async (packageName): Promise<void> => {
        calls.push(`game ${packageName}`);
      },
      size: () => undefined,
    },
    check: (): void => {
      assertCalls += 1;
      if (options.pauseOnCall !== undefined && assertCalls >= options.pauseOnCall) {
        throw new MacroStepError("The user paused all agents in Ghosthands. Wait until they resume.", false, true);
      }
    },
  };
  const runner = new MacroRunner(new Map([["phone", device]]), {
    now: () => time,
    sleep: async (ms) => {
      calls.push(`wait ${ms}`);
      time += ms;
    },
  });
  return { runner, calls };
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
    const timeoutMs = 200;
    const missing = setup({ snapshot: SNAPSHOT });
    await missing.runner.run(
      macro([{ kind: "tap", target: { text: "Not there" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback, timeoutMs }]),
    );
    expect(missing.calls).toEqual(["readUi", "wait 200", "readUi", "tap 0.4000,0.6000"]);

    const noTree = setup({ snapshot: undefined });
    await noTree.runner.run(
      macro([{ kind: "tap", target: { text: "Search" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback, timeoutMs }]),
    );
    expect(noTree.calls).toEqual(["readUi", "wait 200", "readUi", "tap 0.4000,0.6000"]);

    const failedRead = setup({ throwOnRead: true });
    await failedRead.runner.run(
      macro([{ kind: "tap", target: { text: "Search" }, position: { x: 0.4, y: 0.6 }, allowPositionFallback, timeoutMs }]),
    );
    expect(failedRead.calls).toEqual(["readUi", "wait 200", "readUi", "tap 0.4000,0.6000"]);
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
    const device: MacroDevice = {
      kind: "phone",
      name: "Pixel 8",
      look: async (): Promise<MacroLook> => {
        calls.push("check Developer options");
        return { state: "1", elements: [], text: "" };
      },
      click: async () => undefined,
      fill: async () => undefined,
      select: async () => undefined,
      press: async () => undefined,
      scroll: async () => undefined,
      open: async () => undefined,
      special: async () => undefined,
      check: () => undefined,
    };
    const result = await new MacroRunner(new Map([["phone", device]])).run(macro([{ kind: "checkpoint", text: "Developer options" }]));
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
