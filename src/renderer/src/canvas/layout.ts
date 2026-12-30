import { isSessionScreenRef, type ScreenRef } from "./screens";

/** Grid size in cells for one room canvas. */
export interface GridSize {
  readonly cols: number;
  readonly rows: number;
}

/** A panel's place on the grid, measured in whole cells from the top left. */
export interface CellRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One panel on the canvas: a screen placed somewhere on the room's grid. */
export interface CanvasPanel {
  readonly id: string;
  readonly screen: ScreenRef;
  readonly rect: CellRect;
  /** True after the user moved or resized this panel by hand. Auto-placed panels reflow with the grid. */
  readonly pinned: boolean;
}

/** Everything saved for one room's canvas. */
export interface RoomLayout {
  readonly grid: GridSize;
  readonly panels: readonly CanvasPanel[];
  readonly selectedId?: string;
}

export interface CanvasStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_GRID: GridSize = { cols: 4, rows: 3 };
export const MIN_GRID = 1;
export const MAX_GRID = 8;
export const DEFAULT_ROOM_LAYOUT: RoomLayout = { grid: DEFAULT_GRID, panels: [] };
export const ROOM_STORAGE_PREFIX = "ghosthands.canvas.";

export type CanvasDirection = "left" | "right" | "up" | "down";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toInt(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.round(value) : fallback;
}

/** Bounds a grid size to the supported range with whole cells. */
export function clampGrid(grid: GridSize): GridSize {
  return {
    cols: clamp(toInt(grid.cols, DEFAULT_GRID.cols), MIN_GRID, MAX_GRID),
    rows: clamp(toInt(grid.rows, DEFAULT_GRID.rows), MIN_GRID, MAX_GRID),
  };
}

/** The size a new panel asks for before it is fitted to the grid. Phone screens get a taller area. */
export function preferredPanelSize(screen: ScreenRef): { readonly w: number; readonly h: number } {
  switch (screen.kind) {
    case "display":
      return { w: 1, h: 2 };
    case "virtual":
      return { w: 2, h: 1 };
    case "front-cam":
    case "back-cam":
    case "dual-front-cam":
    case "dual-back-cam":
      return { w: 1, h: 2 };
    case "switch":
    case "browser":
    case "app":
      return { w: 2, h: 2 };
    case "own-browser":
      return { w: 1, h: 1 };
  }
}

export function rectsOverlap(a: CellRect, b: CellRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectFits(rect: CellRect, grid: GridSize): boolean {
  return rect.w >= 1 && rect.h >= 1 && rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= grid.cols && rect.y + rect.h <= grid.rows;
}

/** Keeps a panel inside the grid without changing its shape more than needed. */
export function clampRect(rect: CellRect, grid: GridSize): CellRect {
  const w = clamp(toInt(rect.w, 1), 1, grid.cols);
  const h = clamp(toInt(rect.h, 1), 1, grid.rows);
  return {
    x: clamp(toInt(rect.x, 0), 0, grid.cols - w),
    y: clamp(toInt(rect.y, 0), 0, grid.rows - h),
    w,
    h,
  };
}

function fitSize(size: { readonly w: number; readonly h: number }, grid: GridSize): { readonly w: number; readonly h: number } {
  return {
    w: clamp(toInt(size.w, 1), 1, grid.cols),
    h: clamp(toInt(size.h, 1), 1, grid.rows),
  };
}

function findFreeSpot(
  grid: GridSize,
  occupied: readonly CellRect[],
  size: { readonly w: number; readonly h: number },
): CellRect | undefined {
  const fitted = fitSize(size, grid);
  for (let y = 0; y + fitted.h <= grid.rows; y++) {
    for (let x = 0; x + fitted.w <= grid.cols; x++) {
      const candidate: CellRect = { x, y, w: fitted.w, h: fitted.h };
      if (occupied.every((rect) => !rectsOverlap(candidate, rect))) return candidate;
    }
  }
  return undefined;
}

function nearestFreeRect(grid: GridSize, occupied: readonly CellRect[], wanted: CellRect): CellRect | undefined {
  const fitted = clampRect(wanted, grid);
  let best: { readonly rect: CellRect; readonly distance: number } | undefined;
  for (let y = 0; y + fitted.h <= grid.rows; y++) {
    for (let x = 0; x + fitted.w <= grid.cols; x++) {
      const candidate: CellRect = { x, y, w: fitted.w, h: fitted.h };
      if (occupied.some((rect) => rectsOverlap(candidate, rect))) continue;
      const distance = (x - wanted.x) ** 2 + (y - wanted.y) ** 2;
      if (
        best === undefined ||
        distance < best.distance ||
        (distance === best.distance && (y < best.rect.y || (y === best.rect.y && x < best.rect.x)))
      ) {
        best = { rect: candidate, distance };
      }
    }
  }
  return best?.rect;
}

function shrinkRect(rect: CellRect): CellRect {
  if (rect.w >= rect.h && rect.w > 1) return { ...rect, w: rect.w - 1 };
  if (rect.h > 1) return { ...rect, h: rect.h - 1 };
  if (rect.w > 1) return { ...rect, w: rect.w - 1 };
  return rect;
}

function shrinkSize(size: { readonly w: number; readonly h: number }): { readonly w: number; readonly h: number } | undefined {
  if (size.w <= 1 && size.h <= 1) return undefined;
  if (size.w >= size.h && size.w > 1) return { w: size.w - 1, h: size.h };
  if (size.h > 1) return { w: size.w, h: size.h - 1 };
  return { w: size.w - 1, h: size.h };
}

interface Placement {
  readonly panels: CanvasPanel[];
  readonly placed: CanvasPanel;
}

/**
 * Places one panel without disturbing pinned panels. Free cells come first; if the
 * preferred size does not fit, auto-placed panels shrink (largest first), and only
 * then does the new panel ask for a smaller size. shrinkPinned also lets pinned panels shrink.
 */
function autoPlaceInto(
  initial: readonly CanvasPanel[],
  grid: GridSize,
  panel: CanvasPanel,
  preferred: { readonly w: number; readonly h: number },
  shrinkPinned = false,
): Placement | undefined {
  const panels = [...initial];
  const occupied = (): CellRect[] => panels.map((item) => item.rect);
  const desired = fitSize(preferred, grid);

  let spot = findFreeSpot(grid, occupied(), desired);
  if (spot === undefined) {
    for (;;) {
      let largestIndex = -1;
      let largestArea = 1;
      for (let index = 0; index < panels.length; index++) {
        const candidate = panels[index];
        if (candidate === undefined || (candidate.pinned && !shrinkPinned)) continue;
        const area = candidate.rect.w * candidate.rect.h;
        if (area > largestArea) {
          largestArea = area;
          largestIndex = index;
        }
      }
      const largest = panels[largestIndex];
      if (largest === undefined) break;
      const nextRect = shrinkRect(largest.rect);
      if (nextRect.w === largest.rect.w && nextRect.h === largest.rect.h) break;
      panels[largestIndex] = { ...largest, rect: nextRect };
      spot = findFreeSpot(grid, occupied(), desired);
      if (spot !== undefined) break;
    }
  }

  if (spot !== undefined) {
    const placed: CanvasPanel = { ...panel, rect: spot, pinned: false };
    return { panels: [...panels, placed], placed };
  }

  let size = desired;
  for (;;) {
    const next = shrinkSize(size);
    if (next === undefined) break;
    size = next;
    const found = findFreeSpot(grid, occupied(), size);
    if (found !== undefined) {
      const placed: CanvasPanel = { ...panel, rect: found, pinned: false };
      return { panels: [...panels, placed], placed };
    }
  }
  return undefined;
}

function findPanel(layout: RoomLayout, panelId: string): CanvasPanel | undefined {
  return layout.panels.find((panel) => panel.id === panelId);
}

function replacePanel(layout: RoomLayout, panelId: string, next: CanvasPanel): RoomLayout {
  return {
    ...layout,
    panels: layout.panels.map((panel) => (panel.id === panelId ? next : panel)),
  };
}

function nextPanelId(layout: RoomLayout): string {
  let number = 1;
  while (layout.panels.some((panel) => panel.id === `panel-${number}`)) number += 1;
  return `panel-${number}`;
}

/** Adds a panel for a screen, or selects the existing panel that already shows it. */
export function addPanel(layout: RoomLayout, screen: ScreenRef, id?: string): RoomLayout {
  const existing = layout.panels.find((panel) => panel.screen.id === screen.id);
  if (existing !== undefined) return selectPanel(layout, existing.id);
  let panelId = id ?? nextPanelId(layout);
  if (layout.panels.some((panel) => panel.id === panelId)) panelId = nextPanelId(layout);
  const preferred = preferredPanelSize(screen);
  const template: CanvasPanel = {
    id: panelId,
    screen,
    rect: { x: 0, y: 0, w: clamp(preferred.w, 1, layout.grid.cols), h: clamp(preferred.h, 1, layout.grid.rows) },
    pinned: false,
  };
  // A new screen always gets a panel, even on a full canvas: an agent must never act on a phone nobody can see.
  let grid = layout.grid;
  let result =
    autoPlaceInto(layout.panels, grid, template, preferred) ?? autoPlaceInto(layout.panels, grid, template, preferred, true);
  while (result === undefined && (grid.cols < MAX_GRID || grid.rows < MAX_GRID)) {
    grid = grid.cols < MAX_GRID ? { ...grid, cols: grid.cols + 1 } : { ...grid, rows: grid.rows + 1 };
    result = autoPlaceInto(layout.panels, grid, template, preferred);
  }
  if (result === undefined) return layout;
  return { grid, panels: result.panels, selectedId: result.placed.id };
}

export function removePanel(layout: RoomLayout, panelId: string): RoomLayout {
  const panels = layout.panels.filter((panel) => panel.id !== panelId);
  if (panels.length === layout.panels.length) return layout;
  const selectedId = layout.selectedId === panelId ? panels[0]?.id : layout.selectedId;
  return {
    grid: layout.grid,
    panels,
    ...(selectedId === undefined ? {} : { selectedId }),
  };
}

export function selectPanel(layout: RoomLayout, panelId: string | undefined): RoomLayout {
  if (panelId === undefined) {
    if (layout.selectedId === undefined) return layout;
    return { grid: layout.grid, panels: layout.panels };
  }
  if (!layout.panels.some((panel) => panel.id === panelId)) return layout;
  if (layout.selectedId === panelId) return layout;
  return { grid: layout.grid, panels: layout.panels, selectedId: panelId };
}

/** Moves a panel to a cell, snapping it to the nearest free cell when something is in the way. */
export function movePanel(layout: RoomLayout, panelId: string, x: number, y: number): RoomLayout {
  const panel = findPanel(layout, panelId);
  if (panel === undefined) return layout;
  const grid = layout.grid;
  const wanted = clampRect({ x: toInt(x, panel.rect.x), y: toInt(y, panel.rect.y), w: panel.rect.w, h: panel.rect.h }, grid);
  const others = layout.panels.filter((item) => item.id !== panelId).map((item) => item.rect);
  const free = others.every((rect) => !rectsOverlap(wanted, rect));
  const rect = free ? wanted : (nearestFreeRect(grid, others, wanted) ?? panel.rect);
  if (rect.x === panel.rect.x && rect.y === panel.rect.y && rect.w === panel.rect.w && rect.h === panel.rect.h && panel.pinned) {
    return layout;
  }
  return replacePanel(layout, panelId, { ...panel, rect, pinned: true });
}

/** Resizes a panel from its top-left corner, keeping it inside the grid and clear of other panels. */
export function resizePanel(layout: RoomLayout, panelId: string, w: number, h: number): RoomLayout {
  const panel = findPanel(layout, panelId);
  if (panel === undefined) return layout;
  const grid = layout.grid;
  const maxW = grid.cols - panel.rect.x;
  const maxH = grid.rows - panel.rect.y;
  const wantW = clamp(toInt(w, panel.rect.w), 1, maxW);
  const wantH = clamp(toInt(h, panel.rect.h), 1, maxH);
  const others = layout.panels.filter((item) => item.id !== panelId).map((item) => item.rect);
  let best: { readonly rect: CellRect; readonly area: number; readonly diff: number } | undefined;
  for (let width = 1; width <= wantW; width++) {
    for (let height = 1; height <= wantH; height++) {
      const candidate: CellRect = { x: panel.rect.x, y: panel.rect.y, w: width, h: height };
      if (others.some((rect) => rectsOverlap(candidate, rect))) continue;
      const area = width * height;
      const diff = wantW - width + (wantH - height);
      if (
        best === undefined ||
        area > best.area ||
        (area === best.area && (diff < best.diff || (diff === best.diff && (width > best.rect.w || (width === best.rect.w && height > best.rect.h)))))
      ) {
        best = { rect: candidate, area, diff };
      }
    }
  }
  if (best === undefined) return layout;
  const rect = best.rect;
  if (rect.w === panel.rect.w && rect.h === panel.rect.h && panel.pinned) return layout;
  return replacePanel(layout, panelId, { ...panel, rect: { ...rect, x: panel.rect.x, y: panel.rect.y }, pinned: true });
}

/** Which edge or corner of a panel a resize drag pulls. */
export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * The rect a resize drag asks for, pulling one edge or corner by whole cells while the
 * opposite side stays put. The result keeps at least one cell and stays inside the grid.
 */
export function resizeRectByEdge(
  origin: CellRect,
  edge: ResizeEdge,
  dCols: number,
  dRows: number,
  grid: GridSize,
): CellRect {
  const dx = toInt(dCols, 0);
  const dy = toInt(dRows, 0);
  let { x, y, w, h } = origin;
  if (edge.includes("e")) w = origin.w + dx;
  if (edge.includes("s")) h = origin.h + dy;
  if (edge.includes("w")) {
    x = origin.x + dx;
    w = origin.w - dx;
  }
  if (edge.includes("n")) {
    y = origin.y + dy;
    h = origin.h - dy;
  }
  if (w < 1) {
    if (edge.includes("w")) x = origin.x + origin.w - 1;
    w = 1;
  }
  if (h < 1) {
    if (edge.includes("n")) y = origin.y + origin.h - 1;
    h = 1;
  }
  if (x < 0) {
    if (edge.includes("w")) w += x;
    x = 0;
  }
  if (y < 0) {
    if (edge.includes("n")) h += y;
    y = 0;
  }
  if (x + w > grid.cols) {
    if (edge.includes("w")) x = grid.cols - w;
    else w = grid.cols - x;
  }
  if (y + h > grid.rows) {
    if (edge.includes("n")) y = grid.rows - h;
    else h = grid.rows - y;
  }
  w = clamp(w, 1, grid.cols);
  h = clamp(h, 1, grid.rows);
  x = clamp(x, 0, grid.cols - w);
  y = clamp(y, 0, grid.rows - h);
  return { x, y, w, h };
}

/** Puts a panel at an exact rect, keeping it inside the grid and clear of other panels. */
export function setPanelRect(layout: RoomLayout, panelId: string, rect: CellRect): RoomLayout {
  const panel = findPanel(layout, panelId);
  if (panel === undefined) return layout;
  const clamped = clampRect(rect, layout.grid);
  const others = layout.panels.filter((item) => item.id !== panelId).map((item) => item.rect);
  if (others.some((other) => rectsOverlap(clamped, other))) return layout;
  const same =
    clamped.x === panel.rect.x && clamped.y === panel.rect.y && clamped.w === panel.rect.w && clamped.h === panel.rect.h;
  if (same && panel.pinned) return layout;
  return replacePanel(layout, panelId, { ...panel, rect: clamped, pinned: true });
}

/** Changes the grid size and reflows only auto-placed panels; pinned panels stay where the user put them. */
export function setGridSize(layout: RoomLayout, cols: number, rows: number): RoomLayout {
  const grid = clampGrid({ cols, rows });
  if (grid.cols === layout.grid.cols && grid.rows === layout.grid.rows) return layout;
  const fixed: CanvasPanel[] = [];
  const auto: CanvasPanel[] = [];
  for (const panel of layout.panels) {
    if (!panel.pinned) {
      auto.push(panel);
      continue;
    }
    let rect = clampRect(panel.rect, grid);
    if (fixed.some((item) => rectsOverlap(rect, item.rect))) {
      const blocked = fixed.map((item) => item.rect);
      rect = nearestFreeRect(grid, blocked, rect) ?? rect;
    }
    fixed.push({ ...panel, rect });
  }
  let panels: CanvasPanel[] = fixed;
  for (const panel of auto) {
    const result = autoPlaceInto(panels, grid, panel, preferredPanelSize(panel.screen));
    if (result === undefined) {
      panels = [...panels, { ...panel, rect: clampRect(panel.rect, grid) }];
    } else {
      panels = result.panels;
    }
  }
  const selectedId =
    layout.selectedId !== undefined && panels.some((panel) => panel.id === layout.selectedId)
      ? layout.selectedId
      : undefined;
  return {
    grid,
    panels,
    ...(selectedId === undefined ? {} : { selectedId }),
  };
}

/**
 * Moves a phone's panels to the connection it uses now. Switching between USB and Wi-Fi changes the
 * serial, and the old panel would otherwise stay behind, empty and in the way.
 */
export function followConnection(
  layout: RoomLayout,
  isOldConnection: (deviceKey: string) => boolean,
  serial: string,
): RoomLayout {
  let next = layout;
  for (const panel of layout.panels) {
    const { screen } = panel;
    if (screen.deviceKey === serial || !screen.id.startsWith(`${screen.deviceKey}#`) || !isOldConnection(screen.deviceKey)) continue;
    const id = `${serial}${screen.id.slice(screen.deviceKey.length)}`;
    next = next.panels.some((other) => other.screen.id === id)
      ? removePanel(next, panel.id)
      : replacePanel(next, panel.id, { ...panel, screen: { ...screen, id, deviceKey: serial } });
  }
  return next;
}

/** Changes which screen a panel shows, keeping its place and size. */
export function setPanelScreen(layout: RoomLayout, panelId: string, screen: ScreenRef): RoomLayout {
  const panel = findPanel(layout, panelId);
  if (panel === undefined || panel.screen.id === screen.id) return layout;
  const duplicate = layout.panels.find((item) => item.id !== panelId && item.screen.id === screen.id);
  if (duplicate !== undefined) return selectPanel(layout, duplicate.id);
  return replacePanel(layout, panelId, { ...panel, screen });
}

function center(rect: CellRect): { readonly x: number; readonly y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function rangesOverlap(aStart: number, aLength: number, bStart: number, bLength: number): boolean {
  return aStart < bStart + bLength && aStart + aLength > bStart;
}

/** The panel to select when an arrow key moves the selection in a direction. */
export function nextPanelSelection(layout: RoomLayout, direction: CanvasDirection): string | undefined {
  const panels = layout.panels;
  if (panels.length === 0) return undefined;
  const current = panels.find((panel) => panel.id === layout.selectedId);
  if (current === undefined) return panels[0]?.id;
  const from = center(current.rect);
  let best: { readonly id: string; readonly score: number } | undefined;
  for (const candidate of panels) {
    if (candidate.id === current.id) continue;
    const point = center(candidate.rect);
    const dx = point.x - from.x;
    const dy = point.y - from.y;
    let primary: number;
    let secondary: number;
    let aligned: boolean;
    switch (direction) {
      case "right":
        if (!(dx > 0.01)) continue;
        primary = dx;
        secondary = Math.abs(dy);
        aligned = rangesOverlap(current.rect.y, current.rect.h, candidate.rect.y, candidate.rect.h);
        break;
      case "left":
        if (!(dx < -0.01)) continue;
        primary = -dx;
        secondary = Math.abs(dy);
        aligned = rangesOverlap(current.rect.y, current.rect.h, candidate.rect.y, candidate.rect.h);
        break;
      case "down":
        if (!(dy > 0.01)) continue;
        primary = dy;
        secondary = Math.abs(dx);
        aligned = rangesOverlap(current.rect.x, current.rect.w, candidate.rect.x, candidate.rect.w);
        break;
      case "up":
        if (!(dy < -0.01)) continue;
        primary = -dy;
        secondary = Math.abs(dx);
        aligned = rangesOverlap(current.rect.x, current.rect.w, candidate.rect.x, candidate.rect.w);
        break;
    }
    const score = primary + secondary * 2 + (aligned ? 0 : 0.75);
    if (best === undefined || score < best.score || (score === best.score && candidate.id.localeCompare(best.id) < 0)) {
      best = { id: candidate.id, score };
    }
  }
  return best?.id;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

const SCREEN_KINDS: readonly ScreenRef["kind"][] = ["display", "virtual", "front-cam", "back-cam", "switch"];

function isScreenKind(value: string): value is ScreenRef["kind"] {
  return SCREEN_KINDS.some((kind) => kind === value);
}

function parseScreenRef(value: unknown): ScreenRef | undefined {
  if (!isRecord(value)) return undefined;
  const id = stringField(value, "id");
  const deviceKey = stringField(value, "deviceKey");
  const kind = stringField(value, "kind");
  const title = stringField(value, "title");
  const subtitle = stringField(value, "subtitle");
  if (id === undefined || id === "" || deviceKey === undefined || deviceKey === "") return undefined;
  if (kind === undefined || !isScreenKind(kind)) return undefined;
  if (title === undefined || title === "" || subtitle === undefined) return undefined;
  return { id, deviceKey, kind, title, subtitle };
}

function parseRect(value: unknown): CellRect | undefined {
  if (!isRecord(value)) return undefined;
  const x = value["x"];
  const y = value["y"];
  const w = value["w"];
  const h = value["h"];
  if (typeof x !== "number" || !Number.isInteger(x) || x < 0) return undefined;
  if (typeof y !== "number" || !Number.isInteger(y) || y < 0) return undefined;
  if (typeof w !== "number" || !Number.isInteger(w) || w < 1) return undefined;
  if (typeof h !== "number" || !Number.isInteger(h) || h < 1) return undefined;
  return { x, y, w, h };
}

/** Reads a saved room layout tolerantly, keeping defaults for anything missing or malformed. */
export function parseRoomLayout(raw: string | null | undefined): RoomLayout {
  if (raw === null || raw === undefined || raw.trim() === "") return DEFAULT_ROOM_LAYOUT;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_ROOM_LAYOUT;
  }
  if (!isRecord(value)) return DEFAULT_ROOM_LAYOUT;
  const gridValue = value["grid"];
  let grid = DEFAULT_GRID;
  if (isRecord(gridValue)) {
    const cols = gridValue["cols"];
    const rows = gridValue["rows"];
    grid = clampGrid({
      cols: typeof cols === "number" && Number.isInteger(cols) ? cols : DEFAULT_GRID.cols,
      rows: typeof rows === "number" && Number.isInteger(rows) ? rows : DEFAULT_GRID.rows,
    });
  }
  const panelsValue = value["panels"];
  const panels: CanvasPanel[] = [];
  if (Array.isArray(panelsValue)) {
    for (const item of panelsValue) {
      if (!isRecord(item)) continue;
      const id = stringField(item, "id");
      const screen = parseScreenRef(item["screen"]);
      const rectValue = parseRect(item["rect"]);
      if (id === undefined || id === "" || screen === undefined || rectValue === undefined) continue;
      if (panels.some((panel) => panel.id === id || panel.screen.id === screen.id)) continue;
      const rect = clampRect(rectValue, grid);
      if (panels.some((panel) => rectsOverlap(panel.rect, rect))) continue;
      const pinned = item["pinned"] === true;
      panels.push({ id, screen, rect, pinned });
    }
  }
  const selectedRaw = stringField(value, "selectedId");
  const selectedId = selectedRaw !== undefined && panels.some((panel) => panel.id === selectedRaw) ? selectedRaw : undefined;
  return { grid, panels, ...(selectedId === undefined ? {} : { selectedId }) };
}

export function serializeRoomLayout(layout: RoomLayout): string {
  return JSON.stringify({ ...layout, panels: layout.panels.filter((panel) => !isSessionScreenRef(panel.screen)) });
}

export function roomStorageKey(roomId: string): string {
  return `${ROOM_STORAGE_PREFIX}${roomId}`;
}

export function loadRoomLayout(storage: CanvasStorage | undefined, roomId: string): RoomLayout {
  if (storage === undefined) return DEFAULT_ROOM_LAYOUT;
  try {
    return parseRoomLayout(storage.getItem(roomStorageKey(roomId)));
  } catch {
    return DEFAULT_ROOM_LAYOUT;
  }
}

export function saveRoomLayout(storage: CanvasStorage | undefined, roomId: string, layout: RoomLayout): void {
  if (storage === undefined) return;
  try {
    storage.setItem(roomStorageKey(roomId), serializeRoomLayout(layout));
  } catch {
    // Storage can be unavailable; the layout still works for this window.
  }
}
