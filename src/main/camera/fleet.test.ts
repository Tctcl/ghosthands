import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CAMERA_SETTINGS, type CameraEvent, type CameraSettings } from "../../shared/camera.js";
import type { VirtualCameraBackend } from "./backend.js";
import { CameraFleet } from "./fleet.js";
import type { CameraSessionEvent } from "../scrcpy/camera-session.js";

function setup() {
  const events: CameraEvent[] = [];
  const sessions = new Map<string, (event: CameraSessionEvent) => void>();
  const virtualCamera = {
    available: async () => ({ available: true, backend: "test" }),
    start: vi.fn<VirtualCameraBackend["start"]>(),
    pushFrame: vi.fn<VirtualCameraBackend["pushFrame"]>(),
    stop: vi.fn<VirtualCameraBackend["stop"]>(),
  };
  const heard: string[] = [];
  const fleet = new CameraFleet({
    runAdb: async () => Buffer.from("Pixel 8"),
    spawnAdb: () => {
      throw new Error("not used");
    },
    connect: () => {
      throw new Error("not used");
    },
    serverPath: "",
    serverVersion: "",
    virtualCamera,
    audioSink: { available: async () => ({ available: false, backend: "test" }), start: () => undefined, pushFrame: () => undefined, stop: () => undefined },
    emit: (event) => events.push(event),
    onAudio: (serial) => heard.push(serial),
    sessionFactory: (serial, _options, onEvent) => {
      sessions.set(serial, onEvent);
      return { start: () => undefined, stop: () => undefined };
    },
  });
  return { fleet, events, virtualCamera, sessions, heard };
}

const settings = (serial: string): CameraSettings => ({
  ...DEFAULT_CAMERA_SETTINGS,
  serial,
  audioOnly: false,
  camera: { kind: "facing", facing: "front" },
});
const frame = (value: number): CameraSessionEvent => ({ type: "frame", key: true, pts: value, data: new Uint8Array([value]) });

describe("CameraFleet", () => {
  it("runs two phones at once and keeps the first one as the webcam", async () => {
    const { fleet, events, virtualCamera, sessions } = setup();
    await fleet.start(settings("A"));
    await fleet.start(settings("B"), "claude");
    expect(fleet.states().map((state) => [state.serial, state.webcam ?? false])).toEqual([
      ["A", true],
      ["B", false],
    ]);
    expect(virtualCamera.start).toHaveBeenCalledTimes(1);
    sessions.get("A")?.(frame(1));
    sessions.get("B")?.(frame(2));
    expect(virtualCamera.pushFrame.mock.calls.map(([item]) => item.data[0])).toEqual([1]);
    expect(events.filter((event) => event.kind === "frame").map((event) => event.serial)).toEqual(["A", "B"]);
  });

  it("moves the webcam to another phone and frees it without stopping a preview", async () => {
    const { fleet, events, virtualCamera, sessions } = setup();
    await fleet.start(settings("A"));
    await fleet.start(settings("B"), "claude");
    await fleet.setWebcam("B", true);
    expect(fleet.state("A")).toMatchObject({ running: true });
    expect(fleet.state("A").webcam).toBeUndefined();
    expect(fleet.state("B")).toMatchObject({ running: true, webcam: true, startedBy: "claude" });
    expect(events.filter((event) => event.kind === "state" && event.serial === "A").at(-1)).toMatchObject({ state: { running: true } });
    virtualCamera.pushFrame.mockClear();
    sessions.get("A")?.(frame(1));
    expect(virtualCamera.pushFrame).not.toHaveBeenCalled();

    await fleet.setWebcam("B", false);
    expect(fleet.webcam.holder()).toBeUndefined();
    expect(fleet.states()).toHaveLength(2);
    await expect(fleet.setWebcam("C", true)).rejects.toThrow("Start this camera first.");
  });

  it("leaves the webcam to the combined camera", async () => {
    const { fleet } = setup();
    await fleet.webcam.start("combined", { width: 1, height: 1, fps: 1 });
    await fleet.start(settings("A"));
    expect(fleet.state("A")).toMatchObject({ running: true });
    expect(fleet.webcam.holder()).toBe("combined");
    await expect(fleet.setWebcam("A", true)).rejects.toThrow(/combined camera/);
  });

  it("stops one phone or all of them, and passes sound on with its phone", async () => {
    const { fleet, heard, sessions } = setup();
    await fleet.start(settings("A"));
    await fleet.start(settings("B"));
    sessions.get("B")?.({ type: "audio", pts: 0, pcm: new Uint8Array(4) });
    expect(heard).toEqual(["B"]);
    fleet.stop("A");
    expect(fleet.states().map((state) => state.serial)).toEqual(["B"]);
    fleet.stop();
    expect(fleet.state()).toEqual({ running: false, mic: false, phoneSpeaker: false });
  });
});
