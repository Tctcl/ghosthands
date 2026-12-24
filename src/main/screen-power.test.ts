import { describe, expect, it } from "vitest";
import type { ScreenEvent } from "../shared/screen.js";
import { ScreenPowerWatch, parsePowerReading, type PowerReading } from "./screen-power.js";

const AWAKE = "  mWakefulness=Awake\n  mLastWakeTime=88986492 (17593 ms ago)\nmWakefulness=1\n";
const DOZING = "  mWakefulness=Dozing\r\n  mLastWakeTime=88986492 (20141 ms ago)\r\nmWakefulness=3\r\n";

function status(value: "running" | "stopped", display = "main"): ScreenEvent {
  return { serial: "phone", display, kind: "status", status: value };
}
const frame: ScreenEvent = { serial: "phone", display: "main", kind: "frame", key: false, pts: 0, data: new Uint8Array() };

function setup(first: PowerReading | undefined) {
  let now = 10_000;
  const phone = { reading: first, reads: 0 };
  const calls: string[] = [];
  const watch = new ScreenPowerWatch({
    read: () => {
      phone.reads += 1;
      return Promise.resolve(phone.reading);
    },
    changed: (_serial, on) => calls.push(on ? "on" : "off"),
    refresh: () => calls.push("refresh"),
    restart: () => calls.push("restart"),
    now: () => now,
  });
  const pass = async (ms: number): Promise<void> => {
    for (let done = 0; done < ms; done += 500) {
      now += 500;
      await watch.tick();
    }
  };
  return { watch, phone, calls, pass };
}

describe("parsePowerReading", () => {
  it("reads whether the screen is on and when it last woke", () => {
    expect(parsePowerReading(AWAKE)).toEqual({ on: true, wokeAt: 88986492 });
    expect(parsePowerReading(DOZING)).toEqual({ on: false, wokeAt: 88986492 });
    expect(parsePowerReading("mWakefulness=Asleep")).toEqual({ on: false, wokeAt: undefined });
    expect(parsePowerReading("Can't find service: power")).toBeUndefined();
  });
});

describe("ScreenPowerWatch", () => {
  it("says when the screen goes off and asks for a new picture when it comes back", async () => {
    const { watch, phone, calls, pass } = setup({ on: true, wokeAt: 1 });
    watch.note(status("running"));
    await pass(2_000);
    expect(calls).toEqual([]);
    phone.reading = { on: false, wokeAt: 1 };
    await pass(3_000);
    expect(calls).toEqual(["off"]);
    phone.reading = { on: true, wokeAt: 2 };
    await pass(1_500);
    expect(calls).toEqual(["off", "on", "refresh"]);
    watch.note(frame);
    await pass(6_000);
    expect(calls).toEqual(["off", "on", "refresh"]);
  });

  it("notices an off and on between two checks", async () => {
    const { watch, phone, calls, pass } = setup({ on: true, wokeAt: 1 });
    watch.note(status("running"));
    await pass(1_000);
    phone.reading = { on: true, wokeAt: 2 };
    await pass(3_000);
    expect(calls).toEqual(["refresh"]);
  });

  it("starts a new stream when the fresh picture never comes", async () => {
    const { watch, phone, calls, pass } = setup({ on: false, wokeAt: 1 });
    watch.note(status("running"));
    await pass(1_000);
    phone.reading = { on: true, wokeAt: 2 };
    await pass(6_000);
    expect(calls).toEqual(["off", "on", "refresh", "restart"]);
  });

  it("doesn't ask the phone while pictures arrive, and stops with the screen", async () => {
    const { watch, phone, pass } = setup({ on: true, wokeAt: 1 });
    watch.note(status("running"));
    for (let i = 0; i < 10; i++) {
      watch.note(frame);
      await pass(500);
    }
    expect(phone.reads).toBe(0);
    watch.note(status("stopped"));
    await pass(5_000);
    expect(phone.reads).toBe(0);
  });

  it("tells a window that opens later, ignores virtual screens and survives a failed read", async () => {
    const { watch, phone, calls, pass } = setup({ on: false, wokeAt: 1 });
    watch.note(status("running", "room-1"));
    await pass(1_000);
    expect(phone.reads).toBe(0);
    watch.note(status("running"));
    await pass(1_000);
    watch.note(status("running"));
    expect(calls).toEqual(["off", "off"]);
    phone.reading = undefined;
    await pass(3_000);
    expect(calls).toEqual(["off", "off"]);
  });
});
