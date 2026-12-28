import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findNode, type Flow } from "./format.js";
import { smallModelsFirstFlow } from "./official.js";
import { checkRecording, type RecordingProblem } from "./recording.js";

const simpleFlow: Flow = {
  format: 1,
  id: "simple",
  title: "Simple",
  root: {
    id: "all",
    piece: "all_in_order",
    title: "All",
    children: [
      { id: "read", piece: "read_screen", title: "Read" },
      { id: "list", piece: "list_choices", title: "List choices" },
    ],
  },
};

const readData = {
  picture: "01.jpg",
  reads: 1,
  changed: true,
  texts: ["Airplane mode"],
};

function event(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    round: 1,
    node: "read",
    at_ms: 0,
    took_ms: 10,
    status: "ok",
    piece: "read_screen",
    data: readData,
    ...overrides,
  };
}

function recording(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 1,
    id: "run-1",
    flow: simpleFlow,
    task: { goal: "Turn on airplane mode", done_when: { text: "Airplane mode", checked: true } },
    device: { name: "Emulator", width: 1080, height: 2400 },
    recorded: "2026-12-28T10:00:00Z",
    result: { state: "done", steps: 1, took_ms: 120 },
    events: [event()],
    ...overrides,
  };
}

function problemsOf(input: unknown): readonly RecordingProblem[] {
  const result = checkRecording(input);
  return result.ok ? [] : result.problems;
}

function hasProblem(input: unknown, pattern: RegExp): boolean {
  return problemsOf(input).some((problem) => pattern.test(problem.message));
}

describe("recording schema and check", () => {
  it("accepts a small valid recording", () => {
    expect(problemsOf(recording())).toEqual([]);
  });

  it("accepts all result states and rejects an unknown one", () => {
    for (const state of ["done", "stuck", "risky", "invalid_answer", "same_screen", "max_steps", "error", "cancelled"]) {
      expect(problemsOf(recording({ result: { state, steps: 0, took_ms: 0 } }))).toEqual([]);
    }
    expect(problemsOf(recording({ result: { state: "finished", steps: 0, took_ms: 0 } })).length).toBeGreaterThan(0);
  });

  it("rejects unknown fields", () => {
    expect(problemsOf(recording({ extra: true })).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ task: { goal: "Do it", extra: true } })).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ events: [event({ extra: true })] })).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ events: [event({ data: { ...readData, extra: true } })] })).length).toBeGreaterThan(0);
  });

  it("requires an ISO date and time", () => {
    expect(problemsOf(recording({ recorded: "2026-12-28" })).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ recorded: "not a date" })).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ recorded: "2026-12-28T10:00:00+01:00" }))).toEqual([]);
  });

  it("allows only plain picture file names with safe endings", () => {
    for (const picture of ["01.jpg", "shot-2.jpeg", "screen_3.png", "final.webp", "A1.PNG"]) {
      expect(problemsOf(recording({ events: [event({ data: { ...readData, picture } })] }))).toEqual([]);
    }
    for (const picture of [
      "a/b.jpg",
      "a\\b.jpg",
      "../01.jpg",
      "01..jpg",
      "01.gif",
      "a:b.jpg",
      "my screen.jpg",
      "a b.jpg",
      "01",
      "CON.jpg",
      "nul.png",
      "COM1.jpeg",
      "lpt9.webp",
      "PRN.jpg",
      ".jpg",
    ]) {
      expect(problemsOf(recording({ events: [event({ data: { ...readData, picture } })] })).length).toBeGreaterThan(0);
    }
    const withoutPicture = { reads: 1, changed: true, texts: ["Airplane mode"] };
    expect(problemsOf(recording({ events: [event({ data: withoutPicture })] }))).toEqual([]);
  });

  it("checks each piece's event data", () => {
    expect(
      problemsOf(
        recording({
          events: [
            event({ node: "read", at_ms: 0 }),
            event({
              node: "list",
              at_ms: 10,
              piece: "list_choices",
              data: {
                choices: [{ number: 1, text: "tap Airplane mode", x: 540, y: 699 }],
                left_out: [{ text: "done", why: "code_checks_done" }],
              },
            }),
          ],
        }),
      ),
    ).toEqual([]);
    expect(
      problemsOf(recording({ events: [event({ piece: "list_choices", data: { choices: [], left_out: [] } })] })).length,
    ).toBeGreaterThan(0);
    expect(
      problemsOf(
        recording({
          events: [
            event({
              node: "read",
              piece: "decision_model",
              data: { model: "d1-2B", needs: 0.5, top: [{ number: 1, probability: 0.75 }], number: 1 },
            }),
          ],
        }),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("checks that event nodes exist in the flow with the same piece", () => {
    expect(hasProblem(recording({ events: [event({ node: "missing" })] }), /not in the flow/)).toBe(true);
    expect(
      hasProblem(
        recording({
          events: [
            event({
              node: "read",
              piece: "list_choices",
              data: { choices: [], left_out: [] },
            }),
          ],
        }),
        /piece/,
      ),
    ).toBe(true);
  });

  it("checks events are in time order", () => {
    expect(
      problemsOf(
        recording({
          events: [event({ at_ms: 0 }), event({ at_ms: 5 }), event({ at_ms: 5 })],
        }),
      ),
    ).toEqual([]);
    expect(
      hasProblem(
        recording({
          events: [event({ at_ms: 50, node: "read" }), event({ at_ms: 10, node: "read" })],
        }),
        /time order/,
      ),
    ).toBe(true);
  });

  it("has upper limits", () => {
    expect(
      problemsOf(recording({ events: [event({ data: { ...readData, texts: ["x".repeat(1001)] } })] })).length,
    ).toBeGreaterThan(0);
    expect(problemsOf(recording({ events: [event({ took_ms: 24 * 60 * 60 * 1000 + 1 })] })).length).toBeGreaterThan(0);
    const manyEvents = Array.from({ length: 5001 }, () => event());
    expect(hasProblem(recording({ events: manyEvents }), /5000/)).toBe(true);
  });

  it("never throws on cyclic or odd input", () => {
    const cyclic: Record<string, unknown> = {};
    const root: Record<string, unknown> = { id: "root", piece: "all_in_order", title: "Root", children: [] };
    root.children = [root];
    cyclic.flow = { format: 1, id: "loop", title: "Loop", root };
    cyclic.events = [];
    expect(problemsOf(cyclic).length).toBeGreaterThan(0);
    expect(problemsOf(recording({ flow: cyclic })).length).toBeGreaterThan(0);
    expect(problemsOf(null).length).toBeGreaterThan(0);
    expect(problemsOf("not an object").length).toBeGreaterThan(0);
  });
});

interface OldEvent {
  readonly round: number;
  readonly node: string;
  readonly at_ms: number;
  readonly took_ms: number;
  readonly status: string;
  readonly data: unknown;
}

interface OldRun {
  readonly format: number;
  readonly id: string;
  readonly flow: string;
  readonly settings: Record<string, unknown>;
  readonly task: unknown;
  readonly device: unknown;
  readonly recorded: string;
  readonly result: unknown;
  readonly events: readonly OldEvent[];
}

function convertRun(old: OldRun): unknown {
  if (old.flow !== smallModelsFirstFlow.id) {
    throw new Error(`Unknown flow in old run: ${old.flow}`);
  }
  return {
    format: 1,
    id: old.id,
    flow: smallModelsFirstFlow,
    task: old.task,
    device: old.device,
    recorded: `${old.recorded}T00:00:00Z`,
    result: old.result,
    events: old.events.map((item) => {
      const node = findNode(smallModelsFirstFlow, item.node);
      if (node === undefined) throw new Error(`Unknown node in old run: ${item.node}`);
      return {
        round: item.round,
        node: item.node,
        at_ms: item.at_ms,
        took_ms: item.took_ms,
        status: item.status,
        piece: node.piece,
        data: item.data,
      };
    }),
  };
}

describe("the four design runs in the new format", () => {
  const runsDirectory = fileURLToPath(new URL("../../../docs/design/flows/runs/", import.meta.url));

  it("converts all four runs and passes checkRecording", () => {
    const names = readdirSync(runsDirectory);
    expect(names.length).toBe(4);
    for (const name of names) {
      const text = readFileSync(`${runsDirectory}${name}/run.json`, "utf8");
      const old = JSON.parse(text) as OldRun;
      const converted = convertRun(old);
      const checked = checkRecording(converted);
      expect(checked.ok ? [] : checked.problems).toEqual([]);
    }
  });
});
