import { describe, expect, it, vi } from "vitest";
import { cameraSource, COMBINED_SOURCE, screenSource, type MediaPacket } from "../../shared/media.js";
import { leadingParameterSets, MediaRelay } from "./relay.js";

const SPS = [0, 0, 0, 1, 0x67, 0x42, 0x00, 0x1f];
const PPS = [0, 0, 0, 1, 0x68, 0xce];
const IDR = [0, 0, 0, 1, 0x65, 9, 9];
const DELTA = [0, 0, 0, 1, 0x41, 7];
const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());

function setup(ids: Record<string, string> = {}) {
  const refreshScreen = vi.fn<(serial: string, display: string) => void>();
  const changes: (readonly string[])[] = [];
  const relay = new MediaRelay({
    phoneId: (serial) => ids[serial] ?? serial,
    refreshScreen,
    obsChanged: (sources) => changes.push(sources),
  });
  const seen = (id: string, obs = false) => {
    const packets: MediaPacket[] = [];
    return { packets, stop: relay.watch(id, (packet) => packets.push(packet), { obs }) };
  };
  return { relay, refreshScreen, changes, seen };
}

const kinds = (packets: readonly MediaPacket[]) =>
  packets.map((packet) => (packet.kind === "frame" ? (packet.key ? "key" : "delta") : packet.kind));

describe("leadingParameterSets", () => {
  it("cuts the SPS and PPS off a key frame", () => {
    expect(leadingParameterSets(bytes(SPS, PPS, IDR))).toEqual(bytes(SPS, PPS));
    expect(leadingParameterSets(bytes(IDR))).toBeUndefined();
    expect(leadingParameterSets(bytes(DELTA))).toBeUndefined();
  });
});

describe("MediaRelay", () => {
  it("gives a late camera viewer the kept frames from the last key frame on, with its SPS and PPS", () => {
    const { relay, seen } = setup();
    const camera = (event: { key: boolean; data: Uint8Array }) =>
      relay.cameraEvent({ kind: "frame", serial: "A", pts: 1, ...event }, "front");
    relay.cameraEvent({ kind: "config", serial: "A", codec: "avc1.42001f", width: 4, height: 2 }, "front");
    camera({ key: true, data: bytes(SPS, PPS, IDR) });
    camera({ key: false, data: bytes(DELTA) });
    camera({ key: true, data: bytes(IDR) });
    camera({ key: false, data: bytes(DELTA) });

    const { packets } = seen(cameraSource("A", "front"));
    expect(kinds(packets)).toEqual(["config", "key", "delta"]);
    const key = packets[1];
    expect(key?.kind === "frame" ? key.data : undefined).toEqual(bytes(SPS, PPS, IDR));
    expect(seen(cameraSource("A", "back")).packets).toEqual([]);
  });

  it("asks a screen for a key frame and holds frames back until it comes", () => {
    const { relay, refreshScreen, seen } = setup();
    relay.screenEvent({ kind: "config", serial: "A", display: "main", codec: "avc1.42001f", width: 4, height: 2 });
    const { packets } = seen(screenSource("A", "main"));
    expect(refreshScreen).toHaveBeenCalledWith("A", "main");
    const frame = { kind: "frame", serial: "A", display: "main", pts: 1 } as const;
    relay.screenEvent({ ...frame, key: false, data: bytes(DELTA) });
    relay.screenEvent({ ...frame, key: true, data: bytes(SPS, PPS, IDR) });
    relay.screenEvent({ ...frame, key: false, data: bytes(DELTA) });
    expect(kinds(packets)).toEqual(["config", "key", "delta"]);
  });

  it("keeps an OBS address working when the phone's Wi-Fi address changes", () => {
    const { relay, changes, seen } = setup({ "10.0.0.2:5555": "HW1", "10.0.0.9:4000": "HW1" });
    const { packets, stop } = seen(screenSource("HW1", "main"), true);
    expect(changes.at(-1)).toEqual([]);
    const config = { kind: "config", display: "main", codec: "avc1.42001f", width: 4, height: 2 } as const;
    relay.screenEvent({ ...config, serial: "10.0.0.2:5555" });
    expect(changes.at(-1)).toEqual([screenSource("10.0.0.2:5555", "main")]);
    relay.screenEvent({ kind: "status", serial: "10.0.0.2:5555", display: "main", status: "stopped" });
    expect(changes.at(-1)).toEqual([]);
    relay.screenEvent({ ...config, serial: "10.0.0.9:4000" });
    expect(changes.at(-1)).toEqual([screenSource("10.0.0.9:4000", "main")]);
    expect(kinds(packets)).toEqual(["config", "stopped", "config"]);
    stop();
    expect(changes.at(-1)).toEqual([]);
  });

  it("keeps the turn per source, sends it after config and broadcasts changes without dropping frames", () => {
    const { relay, seen } = setup();
    const camera = (event: { key: boolean; data: Uint8Array }) =>
      relay.cameraEvent({ kind: "frame", serial: "A", pts: 1, ...event }, "front");
    relay.cameraEvent({ kind: "turn", serial: "A", turn: 90 }, "front");
    relay.cameraEvent({ kind: "config", serial: "A", codec: "avc1.42001f", width: 4, height: 2 }, "front");
    camera({ key: true, data: bytes(SPS, PPS, IDR) });
    camera({ key: false, data: bytes(DELTA) });

    const first = seen(cameraSource("A", "front"));
    expect(kinds(first.packets)).toEqual(["config", "turn", "key", "delta"]);
    expect(first.packets[1]).toEqual({ kind: "turn", turn: 90 });

    relay.cameraEvent({ kind: "turn", serial: "A", turn: 270 }, "front");
    expect(kinds(first.packets)).toEqual(["config", "turn", "key", "delta", "turn"]);
    expect(first.packets.at(-1)).toEqual({ kind: "turn", turn: 270 });

    const late = seen(cameraSource("A", "front"));
    expect(kinds(late.packets)).toEqual(["config", "turn", "key", "delta"]);

    relay.cameraEvent({ kind: "turn", serial: "A", turn: 270 }, "front");
    expect(kinds(first.packets)).toEqual(["config", "turn", "key", "delta", "turn"]);
  });

  it("sends the remembered turn after config to a viewer that was waiting before the stream started", () => {
    const { relay, seen } = setup();
    const waiting = seen(cameraSource("A", "front"));
    relay.cameraEvent({ kind: "turn", serial: "A", turn: 90 }, "front");
    relay.cameraEvent({ kind: "config", serial: "A", codec: "avc1.42001f", width: 4, height: 2 }, "front");
    relay.cameraEvent({ kind: "frame", serial: "A", key: true, pts: 1, data: bytes(SPS, PPS, IDR) }, "front");
    expect(kinds(waiting.packets)).toEqual(["config", "turn", "key"]);
  });

  it("starts the combined source at its first key frame", () => {
    const { relay, seen } = setup();
    const { packets } = seen(COMBINED_SOURCE);
    const size = { width: 1280, height: 720 };
    relay.combinedFrame({ key: false, pts: 0, data: bytes(DELTA) }, size);
    relay.combinedFrame({ key: true, pts: 1, data: bytes(SPS, PPS, IDR) }, size);
    relay.combinedStopped();
    expect(kinds(packets)).toEqual(["config", "key", "stopped"]);
  });
});
