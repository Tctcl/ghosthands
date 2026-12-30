import { describe, expect, it, vi } from "vitest";
import { lensSchema, type Lens } from "../../shared/pro-camera.js";
import type { AdbRunner } from "../adb.js";
import { lensCameraInfos, parseProLensList, ProLensService } from "./pro-lenses.js";

const MAIN: Lens = lensSchema.parse({
  id: "0",
  facing: "back",
  automatic: true,
  equivalentMm: 24,
  aperture: 1.85,
  zoom: [0.55, 30],
  iso: [48, 1142],
  shutterNs: [26_503, 8_310_343_667],
  ev: { min: -4, max: 4, step: 1 / 6 },
  nearestFocus: 9.5,
  focusPoint: true,
  whiteBalance: ["auto", "daylight"],
  kelvin: true,
  stabilization: ["off", "optical"],
  processing: ["fast", "high"],
  torchLevels: 1,
  raw: true,
  video: [{ width: 3840, height: 2160, maxFps: 60 }],
  photo: [{ width: 4080, height: 3072 }],
});
const TELE: Lens = { ...MAIN, id: "0:5", automatic: false, equivalentMm: 118, aperture: 3.5 };
const FRONT: Lens = { ...MAIN, id: "1", facing: "front", automatic: true, equivalentMm: 24 };

function setup() {
  const calls: string[][] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    calls.push([...args]);
    if (args.includes("tcp:0")) return Buffer.from("1\n");
    if (args.includes("list")) return Buffer.from(`log line\nGHOSTHANDS_LENSES ${JSON.stringify([MAIN, TELE, FRONT])}\n`);
    return Buffer.from("");
  });
  const service = new ProLensService({ runAdb, dexPath: "/resources/dual-camera.dex", exists: (path) => path.endsWith(".dex") });
  return { service, calls, runAdb };
}

describe("pro camera lenses", () => {
  it("parses the lens line and rejects wrong lines", () => {
    const lenses = parseProLensList(`noise\nGHOSTHANDS_LENSES ${JSON.stringify([MAIN, TELE])}\n`);
    expect(lenses.map((lens) => lens.id)).toEqual(["0", "0:5"]);
    expect(() => parseProLensList("nothing")).toThrow(/lens list/);
    expect(() => parseProLensList("GHOSTHANDS_LENSES [")).toThrow(/invalid lens list/);
    expect(() => parseProLensList('GHOSTHANDS_LENSES [{"id":"0"}]')).toThrow(/does not understand/);
    expect(() => parseProLensList("GHOSTHANDS_LENSES []")).toThrow(/no camera lenses/);
  });

  it("lists lenses through ProCameraServer and caches them until the phone disconnects", async () => {
    const { service, calls } = setup();
    const first = await service.lenses("SERIAL1");
    const second = await service.lenses("SERIAL1");
    expect(second).toBe(first);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(["-s", "SERIAL1", "push", "/resources/dual-camera.dex", "/data/local/tmp/ghosthands-dual-camera.dex"]);
    expect(calls[1]?.slice(0, 3)).toEqual(["-s", "SERIAL1", "shell"]);
    expect(calls[1]).toContain("com.ghosthands.dualcam.ProCameraServer");
    expect(calls[1]).toContain("list");

    service.retain(["SERIAL1"]);
    expect(await service.lenses("SERIAL1")).toBe(first);
    expect(calls).toHaveLength(2);
    service.retain([]);
    await service.lenses("SERIAL1");
    expect(calls).toHaveLength(4);
  });

  it("builds camera list entries from lenses", () => {
    expect(lensCameraInfos([MAIN, TELE, FRONT])).toEqual([
      { id: "0", facing: "back", label: "1x main (back)" },
      { id: "0:5", facing: "back", label: "5x tele (back)" },
      { id: "1", facing: "front", label: "1x main (front)" },
    ]);
  });
});
