import { describe, expect, it } from "vitest";
import type { MacroDeviceChoice, MacroRunProgress, MacroStartResult } from "../../shared/macros.js";
import { runScheduledMacro, type ScheduledMacroRuns } from "./scheduler.js";

function done(runId: string, macroName: string, state: "done" | "failed", error?: string): MacroRunProgress {
  return {
    runId,
    macroId: "m1",
    macroName,
    startedBy: "schedule",
    devices: [],
    step: 1,
    totalSteps: 1,
    state,
    ...(error === undefined ? {} : { error }),
  };
}

describe("scheduled macros on several phones", () => {
  it("starts every phone even when one cannot start, waits for the rest, and reports every failure", async () => {
    const started: string[] = [];
    const waits: string[] = [];
    const runs: ScheduledMacroRuns = {
      start: async (input, _actor, startedBy) => {
        const serial = input.devices[0]?.device ?? "?";
        started.push(`${serial}:${startedBy ?? ""}`);
        if (serial === "S2") return { ok: false, error: "S2 is not connected." };
        return { ok: true, runId: serial } satisfies MacroStartResult;
      },
      wait: async (runId) => {
        waits.push(runId);
        if (runId === "S3") return done(runId, "Macro", "failed", "Step 1 failed.");
        return done(runId, "Macro", "done");
      },
    };
    const macro = { id: "m1", devices: [{ id: "phone", kind: "phone" as const }] };
    let error: unknown;
    try {
      await runScheduledMacro(runs, macro, { serials: ["S1", "S2", "S3"], devices: undefined });
    } catch (caught) {
      error = caught;
    }
    expect(started).toEqual(["S1:schedule", "S2:schedule", "S3:schedule"]);
    expect(waits).toEqual(["S1", "S3"]);
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : "";
    expect(message).toContain("S2: S2 is not connected.");
    expect(message).toContain("S3: Step 1 failed.");
  });

  it("starts a schedule with devices as one run", async () => {
    const choices: MacroDeviceChoice[][] = [];
    const runs: ScheduledMacroRuns = {
      start: async (input) => {
        choices.push([...input.devices]);
        return { ok: true, runId: "one" };
      },
      wait: async (runId) => done(runId, "Macro", "done"),
    };
    await runScheduledMacro(
      runs,
      { id: "m1", devices: [{ id: "phone", kind: "phone" }, { id: "shop", kind: "browser" }] },
      { serials: [], devices: [{ slot: "phone", device: "S1" }, { slot: "shop", device: "new" }] },
    );
    expect(choices).toEqual([[{ slot: "phone", device: "S1" }, { slot: "shop", device: "new" }]]);
  });
});
