import { z } from "zod";
import type { CameraInfo } from "../../shared/camera.js";
import { lensSchema, type Lens } from "../../shared/pro-camera.js";
import { lensCameraLabel } from "../../shared/actions/camera.js";
import type { AdbRunner } from "../adb.js";
import { DEVICE_PRO_CAMERA_DEX_PATH, proCameraListShellArgs } from "../scrcpy/pro-camera-session.js";

export const LENS_LIST_MARKER = "GHOSTHANDS_LENSES ";
const PUSH_TIMEOUT_MS = 30_000;
const LIST_TIMEOUT_MS = 10_000;

/** Reads the lens list line printed by `ProCameraServer list`. */
export function parseProLensList(output: string): readonly Lens[] {
  const line = output
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(LENS_LIST_MARKER));
  if (line === undefined) throw new Error("The camera program did not print its lens list.");
  const text = line.slice(LENS_LIST_MARKER.length).trim();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The camera program sent an invalid lens list.");
  }
  const parsed = z.array(lensSchema).safeParse(raw);
  if (!parsed.success) throw new Error("The camera program sent a lens list Ghosthands does not understand.");
  if (parsed.data.length === 0) throw new Error("The phone reported no camera lenses.");
  return parsed.data;
}

export function lensCameraInfos(lenses: readonly Lens[]): readonly CameraInfo[] {
  return lenses.map((lens) => ({
    id: lens.id,
    ...(lens.facing === "front" ? { facing: "front" as const } : lens.facing === "back" ? { facing: "back" as const } : {}),
    label: lensCameraLabel(lens, lenses),
  }));
}

export interface ProLensDeps {
  readonly runAdb: AdbRunner;
  readonly dexPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly log?: (line: string) => void;
}

/** Lists lenses through ProCameraServer and keeps them per phone while it stays connected. */
export class ProLensService {
  private readonly cache = new Map<string, readonly Lens[]>();
  private readonly pending = new Map<string, Promise<readonly Lens[]>>();

  constructor(private readonly deps: ProLensDeps) {}

  async lenses(serial: string): Promise<readonly Lens[]> {
    const cached = this.cache.get(serial);
    if (cached !== undefined) return cached;
    const running = this.pending.get(serial);
    if (running !== undefined) return running;
    const promise = this.load(serial);
    this.pending.set(serial, promise);
    try {
      const lenses = await promise;
      this.cache.set(serial, lenses);
      return lenses;
    } finally {
      this.pending.delete(serial);
    }
  }

  forget(serial: string): void {
    this.cache.delete(serial);
  }

  /** Drops cached lenses of phones that are no longer connected. */
  retain(serials: readonly string[]): void {
    const connected = new Set(serials);
    for (const serial of Array.from(this.cache.keys())) {
      if (!connected.has(serial)) this.cache.delete(serial);
    }
  }

  private async load(serial: string): Promise<readonly Lens[]> {
    const dexPath = this.deps.dexPath;
    if (dexPath === undefined || dexPath.trim() === "" || !this.deps.exists(dexPath)) {
      throw new Error("The pro camera helper is missing. Build it with pnpm build:dual-camera.");
    }
    await this.deps.runAdb(["-s", serial, "push", dexPath, DEVICE_PRO_CAMERA_DEX_PATH], { timeoutMs: PUSH_TIMEOUT_MS });
    const output = await this.deps.runAdb(
      ["-s", serial, ...proCameraListShellArgs(DEVICE_PRO_CAMERA_DEX_PATH)],
      { timeoutMs: LIST_TIMEOUT_MS },
    );
    const text = output.toString("utf8");
    this.deps.log?.(`[pro camera list ${serial}] ${text.trim()}`);
    return parseProLensList(text);
  }
}
