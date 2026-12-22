import { describe, expect, it, vi } from "vitest";
import type { AudioFormat, AudioFrame, AudioSinkBackend } from "../camera/backend.js";
import type { CameraSessionEvent, CameraSessionOptions } from "../scrcpy/camera-session.js";
import { PhoneMicService, type PhoneMicSession } from "./phone-mic.js";

function setup(options: {
  available?: boolean;
  startError?: string;
  sessionError?: string;
} = {}) {
  const pushed: AudioFrame[] = [];
  const startedFormats: AudioFormat[] = [];
  const backendStops = vi.fn<() => void>();
  const backend: AudioSinkBackend = {
    kind: "vb-cable",
    available: async () => ({
      available: options.available ?? true,
      backend: "vb-cable",
      ...(options.available === false ? { reason: "VB-Cable was not found." } : {}),
    }),
    start: async (format) => {
      startedFormats.push(format);
    },
    pushFrame: (frame) => pushed.push(frame),
    stop: backendStops,
  };
  let emit: ((event: CameraSessionEvent) => void) | undefined;
  let sessionOptions: CameraSessionOptions | undefined;
  const sessionStart = vi.fn<() => void>();
  const sessionStop = vi.fn<() => void>();
  const session: PhoneMicSession = {
    start: () => {
      sessionStart();
      emit?.({ type: "status", status: "running" });
      if (options.startError !== undefined) {
        emit?.({ type: "status", status: "error", message: options.startError });
      }
    },
    stop: sessionStop,
  };
  const events: string[] = [];
  const service = new PhoneMicService({
    createBackend: () => backend,
    sinkName: "CABLE Input",
    sessionFactory: (_serial, opts, onEvent) => {
      sessionOptions = opts;
      emit = onEvent;
      return session;
    },
    log: (line) => events.push(line),
  });
  return {
    service,
    pushed,
    startedFormats,
    backendStops,
    sessionStart,
    sessionStop,
    sessionOptions: () => sessionOptions,
    emit: (event: CameraSessionEvent) => emit?.(event),
    events,
  };
}

describe("PhoneMicService", () => {
  it("starts the scrcpy mic session, routes PCM to the backend and stops cleanly", async () => {
    const fixture = setup();
    const state = await fixture.service.start("SERIAL1", "claude-code");
    expect(state).toEqual({ running: true, serial: "SERIAL1", startedBy: "claude-code", sink: "CABLE Input" });
    expect(fixture.sessionOptions()).toMatchObject({ video: false, audioSource: "mic", audioBufferMs: 80 });
    expect(fixture.startedFormats[0]).toEqual({
      sampleRate: 48_000,
      channels: 2,
      encoding: "s16le",
      bufferMs: 80,
      name: "CABLE Input",
    });
    fixture.emit({ type: "audio", pts: 5, pcm: new Uint8Array([1, 2, 3, 4]) });
    expect(fixture.pushed).toEqual([{ data: new Uint8Array([1, 2, 3, 4]), pts: 5 }]);

    const stopped = await fixture.service.stop();
    expect(stopped).toEqual({ running: false, sink: "CABLE Input" });
    expect(fixture.sessionStop).toHaveBeenCalled();
    expect(fixture.backendStops).toHaveBeenCalled();
  });

  it("refuses a second start while Phone mic is running", async () => {
    const fixture = setup();
    await fixture.service.start("SERIAL1");
    await expect(fixture.service.start("SERIAL2")).rejects.toThrow(/already running on SERIAL1/);
  });

  it("reports an unavailable backend without starting a session", async () => {
    const fixture = setup({ available: false });
    await expect(fixture.service.start("SERIAL1")).rejects.toThrow(/VB-Cable was not found/);
    expect(fixture.sessionStart).not.toHaveBeenCalled();
    expect(fixture.service.state().running).toBe(false);
  });

  it("stops the backend and reports the session error when the audio stream fails during start", async () => {
    const fixture = setup({ startError: "The phone's audio stream stopped." });
    await expect(fixture.service.start("SERIAL1")).rejects.toThrow(/audio stream stopped/);
    expect(fixture.backendStops).toHaveBeenCalled();
    expect(fixture.service.state().running).toBe(false);
  });

  it("cleans up when the stream ends after it was running", async () => {
    const fixture = setup();
    await fixture.service.start("SERIAL1");
    fixture.emit({ type: "status", status: "error", message: "Another app took the microphone." });
    expect(fixture.backendStops).toHaveBeenCalled();
    expect(fixture.service.state().running).toBe(false);
  });
});
