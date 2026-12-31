import type { CameraFacing, CameraInfo } from "../../shared/camera.js";

interface Entry {
  readonly id: string;
  facing: CameraFacing | undefined;
  external: boolean;
}

function parseFacing(raw: string): { facing?: CameraFacing; external: boolean } {
  const value = raw.trim().toLowerCase();
  if (value === "front" || value === "1") return { facing: "front", external: false };
  if (value === "back" || value === "0") return { facing: "back", external: false };
  return { external: value === "external" || value === "2" };
}

function labelFor(entry: Entry): string {
  if (entry.facing === "front") return `Camera ${entry.id} (front)`;
  if (entry.facing === "back") return `Camera ${entry.id} (back)`;
  if (entry.external) return `Camera ${entry.id} (external)`;
  return `Camera ${entry.id}`;
}

/**
 * Reads camera ids and facings from `adb shell dumpsys media.camera`.
 * Real dumps vary by Android version: newer dumps use
 * "== Camera HAL device device@1.1/internal/0 (v1.4) static information: ==".
 * This takes those blocks, "Camera N information" blocks with "Camera ID" and "Facing"
 * lines, and ignores everything else.
 */
export function parseCameraList(output: string): CameraInfo[] {
  const entries = new Map<string, Entry>();
  let currentId: string | undefined;
  const ensure = (id: string): Entry => {
    const existing = entries.get(id);
    if (existing !== undefined) return existing;
    const created: Entry = { id, facing: undefined, external: false };
    entries.set(id, created);
    return created;
  };

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    const halBlock = /^==?\s*Camera HAL device\b.*\/(\d+)\b.*\bstatic information\b/i.exec(line);
    if (halBlock?.[1] !== undefined) {
      currentId = halBlock[1];
      ensure(currentId);
      continue;
    }
    const block = /^Camera\s+(\d+)\s+information\s*:/i.exec(line);
    if (block?.[1] !== undefined) {
      currentId = block[1];
      ensure(currentId);
      continue;
    }
    const idLine = /^Camera\s+ID\s*:\s*(\d+)\b/i.exec(line);
    if (idLine?.[1] !== undefined) {
      currentId = idLine[1];
      ensure(currentId);
      continue;
    }
    const facingLine = /^Facing\s*:\s*([A-Za-z0-9]+)/i.exec(line);
    if (facingLine?.[1] !== undefined && currentId !== undefined) {
      const parsed = parseFacing(facingLine[1]);
      const entry = ensure(currentId);
      if (parsed.facing !== undefined) entry.facing = parsed.facing;
      if (parsed.external) entry.external = true;
    }
  }

  return [...entries.values()]
    .toSorted((a, b) => Number.parseInt(a.id, 10) - Number.parseInt(b.id, 10))
    .map((entry) => ({
      id: entry.id,
      ...(entry.facing === undefined ? {} : { facing: entry.facing }),
      label: labelFor(entry),
    }));
}
