import { describe, expect, it } from "vitest";
import {
  loadLenses,
  openCameraFolder,
  sendCameraChange,
  startCameraRecording,
  stopCameraRecording,
  takeCameraPhoto,
  type ProCameraBridge,
} from "./bridge";
import { BACK_LENSES, makeSettings } from "./fixtures";

function fakeBridge(overrides: Partial<ProCameraBridge> = {}): ProCameraBridge {
  return {
    cameraLenses: async () => ({ ok: true, lenses: BACK_LENSES }),
    cameraChange: async () => ({ ok: true, settings: makeSettings() }),
    cameraPhoto: async () => ({ ok: true, files: ["photo.jpg"], taken: [], settings: makeSettings(), preview: "data:image/jpeg;base64,AA==" }),
    cameraRecordStart: async () => ({ ok: true }),
    cameraRecordStop: async () => ({ ok: true, files: ["video.mp4"] }),
    openCameraFolder: async () => undefined,
    ...overrides,
  };
}

describe("pro camera bridge", () => {
  it("loads lenses for the phone and keeps the lenses the phone reported", async () => {
    const calls: string[] = [];
    const bridge = fakeBridge({
      cameraLenses: async (serial) => {
        calls.push(serial);
        return { ok: true, lenses: BACK_LENSES };
      },
    });
    expect(await loadLenses(bridge, "SERIAL1")).toEqual(BACK_LENSES);
    expect(calls).toEqual(["SERIAL1"]);
  });

  it("falls back quietly when lenses cannot be read", async () => {
    expect(await loadLenses(fakeBridge({ cameraLenses: async () => ({ ok: false, error: "No camera." }) }), "S")).toBeUndefined();
    expect(await loadLenses(fakeBridge({ cameraLenses: async () => ({ ok: true, lenses: [] }) }), "S")).toBeUndefined();
    expect(
      await loadLenses(
        fakeBridge({
          cameraLenses: async () => {
            throw new Error("The phone did not answer.");
          },
        }),
        "S",
      ),
    ).toBeUndefined();
  });

  it("sends one change with the serial and returns the settings the phone answered", async () => {
    const calls: { serial: string; change: unknown }[] = [];
    const answer = makeSettings({ iso: 800 });
    const bridge = fakeBridge({
      cameraChange: async (serial, change) => {
        calls.push({ serial, change });
        return { ok: true, settings: answer };
      },
    });
    expect(await sendCameraChange(bridge, "SERIAL1", { iso: 1000 })).toEqual({ ok: true, settings: answer });
    expect(calls).toEqual([{ serial: "SERIAL1", change: { iso: 1000 } }]);
  });

  it("turns change failures into plain messages", async () => {
    expect(
      await sendCameraChange(
        fakeBridge({ cameraChange: async () => ({ ok: false, error: "The selected lens has no manual ISO." }) }),
        "S",
        { iso: 100 },
      ),
    ).toEqual({ ok: false, error: "The selected lens has no manual ISO." });
    expect(await sendCameraChange(fakeBridge({ cameraChange: async () => ({ ok: false, error: "" }) }), "S", { iso: 100 })).toEqual({
      ok: false,
      error: "The camera did not accept that change.",
    });
    expect(
      await sendCameraChange(
        fakeBridge({
          cameraChange: async () => {
            throw new Error("The camera stopped.");
          },
        }),
        "S",
        { iso: 100 },
      ),
    ).toEqual({ ok: false, error: "The camera stopped." });
  });

  it("takes photos and returns files and preview", async () => {
    const requests: unknown[] = [];
    const bridge = fakeBridge({
      cameraPhoto: async (serial, request) => {
        requests.push({ serial, request });
        return { ok: true, files: ["a.jpg", "b.dng"], taken: [], settings: makeSettings(), preview: "data:image/jpeg;base64,AA==" };
      },
    });
    const request = { format: "both", quality: 95, count: 1, flash: false } as const;
    expect(await takeCameraPhoto(bridge, "SERIAL1", request)).toEqual({
      ok: true,
      files: ["a.jpg", "b.dng"],
      preview: "data:image/jpeg;base64,AA==",
    });
    expect(requests).toEqual([{ serial: "SERIAL1", request }]);
    expect(await takeCameraPhoto(fakeBridge({ cameraPhoto: async () => ({ ok: false, error: "The storage is full." }) }), "S", request)).toEqual({
      ok: false,
      error: "The storage is full.",
    });
    expect(
      await takeCameraPhoto(
        fakeBridge({
          cameraPhoto: async () => {
            throw new Error("The camera stopped.");
          },
        }),
        "S",
        request,
      ),
    ).toEqual({ ok: false, error: "The camera stopped." });
  });

  it("starts and stops recording and says where it failed", async () => {
    const calls: string[] = [];
    const bridge = fakeBridge({
      cameraRecordStart: async (serial) => {
        calls.push(`start:${serial}`);
        return { ok: true };
      },
      cameraRecordStop: async (serial) => {
        calls.push(`stop:${serial}`);
        return { ok: true, files: ["video.mp4"] };
      },
    });
    expect(await startCameraRecording(bridge, "S")).toEqual({ ok: true });
    expect(await stopCameraRecording(bridge, "S")).toEqual({ ok: true, files: ["video.mp4"] });
    expect(calls).toEqual(["start:S", "stop:S"]);
    expect(
      await startCameraRecording(fakeBridge({ cameraRecordStart: async () => ({ ok: false, error: "No storage." }) }), "S"),
    ).toEqual({ ok: false, error: "No storage." });
    expect(
      await stopCameraRecording(
        fakeBridge({
          cameraRecordStop: async () => {
            throw new Error("Recording already ended.");
          },
        }),
        "S",
      ),
    ).toEqual({ ok: false, error: "Recording already ended." });
  });

  it("opens the photo folder and reports a failure in plain words", async () => {
    expect(await openCameraFolder(fakeBridge())).toBeUndefined();
    expect(
      await openCameraFolder(
        fakeBridge({
          openCameraFolder: async () => {
            throw new Error("The folder is missing.");
          },
        }),
      ),
    ).toBe("The folder is missing.");
    expect(
      await openCameraFolder(
        fakeBridge({
          openCameraFolder: async () => {
            throw "";
          },
        }),
      ),
    ).toBe("Could not open the photo folder.");
  });
});
