import { describe, expect, it } from "vitest";
import type { Device } from "../../../shared/devices.js";
import { MAIN_DISPLAY } from "../../../shared/screen.js";
import type { CanvasPanel } from "./layout";
import { broadcastProblem, bulkMacroMessage, phoneScreens, screensInGroup } from "./many";
import { cameraScreenRef, displayScreenRef, type ScreenRef } from "./screens";

const USB = "32181FDH3001ER";
const WIFI = "192.168.0.20:5555";
const EMULATOR = "emulator-5554";
const devices: readonly Device[] = [USB, WIFI, EMULATOR].map((serial) => ({ serial, state: "device" }));

function panel(screen: ScreenRef): CanvasPanel {
  return { id: `panel-${screen.id}`, screen, rect: { x: 0, y: 0, w: 1, h: 1 }, pinned: false };
}

const screens = phoneScreens([
  panel(displayScreenRef(USB, MAIN_DISPLAY, "One")),
  panel(displayScreenRef(WIFI, MAIN_DISPLAY, "Two")),
  panel(displayScreenRef(EMULATOR, MAIN_DISPLAY, "Three")),
  panel(cameraScreenRef(USB, "back", "One")),
]);
const nameFor = (serial: string): string => (serial === USB ? "One" : serial === WIFI ? "Two" : "Three");

describe("phone screens on the canvas", () => {
  it("leaves out panels that can't take input", () => {
    expect(screens.map((screen) => screen.serial)).toEqual([USB, WIFI, EMULATOR]);
  });

  it("picks by how the phone is connected", () => {
    expect(screensInGroup(screens, devices, "all")).toHaveLength(3);
    expect(screensInGroup(screens, devices, "usb").map((screen) => screen.serial)).toEqual([USB]);
    expect(screensInGroup(screens, devices, "wifi").map((screen) => screen.serial)).toEqual([WIFI]);
    expect(screensInGroup(screens, devices, "emulator").map((screen) => screen.serial)).toEqual([EMULATOR]);
  });
});

describe("results from several phones", () => {
  it("says nothing when input reached every screen", () => {
    expect(broadcastProblem({ results: [{ serial: USB, display: "main", ok: true }] }, nameFor)).toBeUndefined();
  });

  it("names the phone input didn't reach", () => {
    const outcome = {
      results: [
        { serial: USB, display: "main", ok: true },
        { serial: WIFI, display: "main", ok: false, error: "The screen is not open." },
      ],
    };
    expect(broadcastProblem(outcome, nameFor)).toBe("Input reached 1 of 2 screens. Two: The screen is not open.");
  });

  it("counts macro runs and keeps every reason", () => {
    const ok = { serial: USB, display: "main", ok: true };
    expect(bulkMacroMessage("Daily", { ok: true, results: [ok] }, nameFor)).toEqual({ ok: true, text: "Ran Daily on 1 screen." });
    expect(
      bulkMacroMessage("Daily", { ok: true, results: [ok, { serial: WIFI, display: "room-1", ok: false, error: "offline" }] }, nameFor),
    ).toEqual({ ok: false, text: "Ran Daily on 1 of 2 screens. Two (room-1): offline" });
    expect(bulkMacroMessage("Daily", { ok: false, error: "Agents are paused." }, nameFor)).toEqual({
      ok: false,
      text: "Agents are paused.",
    });
  });
});
