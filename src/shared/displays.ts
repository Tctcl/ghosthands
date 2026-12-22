/**
 * Physical displays reported by `adb shell dumpsys display`.
 * Pure parsing, so the hub and tests can share it without a device.
 */

export interface PhysicalDisplay {
  /** Android logical display id: 0 is the main screen. */
  readonly id: number;
  readonly name: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly rotation?: number;
}

/** Inner text of each `Marker{...}` block, with nested braces balanced. */
function bracedBlocks(output: string, marker: string): string[] {
  const blocks: string[] = [];
  let from = 0;
  for (;;) {
    const at = output.indexOf(marker, from);
    if (at === -1) break;
    let depth = 1;
    let index = at + marker.length;
    const start = index;
    while (index < output.length && depth > 0) {
      const char = output[index];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      index++;
    }
    if (depth !== 0) break;
    blocks.push(output.slice(start, index - 1));
    from = index;
  }
  return blocks;
}

function positiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseDisplayInfo(inner: string): PhysicalDisplay | undefined {
  const idMatch = /\bdisplayId\s+(\d+)\b/.exec(inner);
  if (idMatch === null) return undefined;
  const id = positiveInt(idMatch[1]);
  if (id === undefined) return undefined;
  const nameMatch = /^\s*"([^"]*)"/.exec(inner);
  const name = nameMatch?.[1]?.trim() ?? "";
  const sizeMatch = /\breal\s+(\d+)\s*x\s*(\d+)\b/.exec(inner) ?? /\b(\d+)\s*x\s*(\d+)\b/.exec(inner);
  const densityMatch = /\bdensity\s+(\d+)\b/.exec(inner);
  const rotationMatch = /\brotation\s+(\d+)\b/.exec(inner);
  const width = positiveInt(sizeMatch?.[1]);
  const height = positiveInt(sizeMatch?.[2]);
  const dpi = positiveInt(densityMatch?.[1]);
  const rotation = positiveInt(rotationMatch?.[1]);
  return {
    id,
    name: name === "" ? `Display ${id}` : name,
    ...(width === undefined || width === 0 ? {} : { width }),
    ...(height === undefined || height === 0 ? {} : { height }),
    ...(dpi === undefined || dpi === 0 ? {} : { dpi }),
    ...(rotation === undefined ? {} : { rotation }),
  };
}

function parseDeviceInfo(inner: string, id: number): PhysicalDisplay | undefined {
  const nameMatch = /^\s*"([^"]*)"[:,\s]/.exec(inner);
  const name = nameMatch?.[1]?.trim() ?? "";
  const sizeMatch = /\b(\d+)\s*x\s*(\d+)\b/.exec(inner);
  const densityMatch = /\bdensity\s+(\d+)\b/.exec(inner);
  const width = positiveInt(sizeMatch?.[1]);
  const height = positiveInt(sizeMatch?.[2]);
  const dpi = positiveInt(densityMatch?.[1]);
  if (width === undefined && height === undefined && dpi === undefined && name === "") return undefined;
  return {
    id,
    name: name === "" ? `Display ${id}` : name,
    ...(width === undefined || width === 0 ? {} : { width }),
    ...(height === undefined || height === 0 ? {} : { height }),
    ...(dpi === undefined || dpi === 0 ? {} : { dpi }),
  };
}

function mergeDisplay(current: PhysicalDisplay | undefined, next: PhysicalDisplay): PhysicalDisplay {
  if (current === undefined) return next;
  const name = current.name !== `Display ${current.id}` && current.name !== "" ? current.name : next.name;
  const width = current.width ?? next.width;
  const height = current.height ?? next.height;
  const dpi = current.dpi ?? next.dpi;
  const rotation = current.rotation ?? next.rotation;
  return {
    id: current.id,
    name,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(dpi === undefined ? {} : { dpi }),
    ...(rotation === undefined ? {} : { rotation }),
  };
}

/**
 * Parses the physical and logical displays from `dumpsys display`.
 * Reads `DisplayInfo{"Name", displayId N, ... real W x H ... density N ...}` blocks and falls
 * back to `DisplayDeviceInfo{...}` blocks tied to a `Display N:` or `mDisplayId=N` header.
 */
export function parsePhysicalDisplays(output: string): PhysicalDisplay[] {
  if (output.trim() === "") return [];
  const displays = new Map<number, PhysicalDisplay>();

  for (const block of bracedBlocks(output, "DisplayInfo{")) {
    const parsed = parseDisplayInfo(block);
    if (parsed === undefined) continue;
    displays.set(parsed.id, mergeDisplay(displays.get(parsed.id), parsed));
  }

  // Some Android versions print DisplayDeviceInfo blocks without a DisplayInfo block for the
  // same display. Tie each block to the nearest Display N: or mDisplayId=N header above it.
  const lines = output.split(/\r?\n/);
  let headerId: number | undefined;
  for (const line of lines) {
    const header = /^\s*Display\s+(\d+):\s*$/.exec(line);
    if (header !== null) {
      headerId = positiveInt(header[1]);
      continue;
    }
    const displayIdLine = /\bmDisplayId=(\d+)\b/.exec(line);
    if (displayIdLine !== null) {
      const parsed = positiveInt(displayIdLine[1]);
      if (parsed !== undefined) headerId = parsed;
    }
  }

  // Extract DisplayDeviceInfo blocks with their line position so each gets its preceding header.
  const deviceBlocks: Array<{ readonly at: number; readonly inner: string }> = [];
  const marker = "DisplayDeviceInfo{";
  let from = 0;
  for (;;) {
    const at = output.indexOf(marker, from);
    if (at === -1) break;
    let depth = 1;
    let index = at + marker.length;
    const start = index;
    while (index < output.length && depth > 0) {
      const char = output[index];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      index++;
    }
    if (depth !== 0) break;
    deviceBlocks.push({ at, inner: output.slice(start, index - 1) });
    from = index;
  }
  for (const block of deviceBlocks) {
    const before = output.slice(0, block.at);
    let id: number | undefined;
    for (const match of before.matchAll(/^\s*Display\s+(\d+):\s*$/gm)) {
      id = positiveInt(match[1]);
    }
    const mDisplayIdMatches = [...before.matchAll(/\bmDisplayId=(\d+)\b/g)];
    const lastMDisplayId = mDisplayIdMatches.at(-1);
    if (lastMDisplayId !== undefined) {
      // Prefer the closest header, whichever kind appears last in the text.
      const headerPos = before.lastIndexOf(`Display ${id ?? ""}:`);
      const displayIdPos = lastMDisplayId.index ?? -1;
      const parsed = positiveInt(lastMDisplayId[1]);
      if (headerPos === -1 || displayIdPos > headerPos) id = parsed;
    }
    if (id === undefined) id = headerId;
    if (id === undefined) continue;
    if (displays.has(id)) continue;
    const parsed = parseDeviceInfo(block.inner, id);
    if (parsed !== undefined) displays.set(id, parsed);
  }

  return [...displays.values()].toSorted((a, b) => a.id - b.id);
}
