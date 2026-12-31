import { surfaceFor } from "../surfaces";
import type { ScreenRef } from "./screens";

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

/** The size a new panel asks for before it is fitted to the grid. */
export function preferredPanelSize(screen: ScreenRef): { readonly w: number; readonly h: number } {
  return surfaceFor(screen)?.size(screen) ?? { w: 2, h: 2 };
}

/** How much of a panel's picture area is filled by the picture itself, from 0 to 1. */
export function panelFillRatio(
  screen: ScreenRef,
  rect: CellRect,
  grid: GridSize,
  options?: LayoutOptions,
): number {
  return fillRatio(rect, panelVisual(screen, grid, resolveMetrics(options)).metrics);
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

interface ArrangementItem {
  readonly id: string;
  readonly screen: ScreenRef;
  readonly previous: CellRect;
}

interface PanelVisual {
  readonly metrics: PanelPixelMetrics;
  readonly preferred: { readonly w: number; readonly h: number };
  readonly preferredArea: number;
}

interface SizeChoice {
  readonly w: number;
  readonly h: number;
  readonly fill: number;
  readonly pictureArea: number;
}

interface SearchState {
  readonly rects: readonly CellRect[];
  readonly lastKey: number;
  readonly movement: number;
  readonly minFill: number;
  readonly fillSum: number;
  readonly filled: number;
}

interface ArrangementResult {
  readonly rects: ReadonlyMap<string, CellRect>;
  readonly score: number;
}

interface FixedItem {
  readonly screen: ScreenRef;
  readonly rect: CellRect;
}

/** Narrower than this, a panel's title and buttons don't fit. */
const READABLE_WIDTH = 240;

/** On a fine grid a panel asks for more cells in the same shape, as long as the grid has them. */
function readableSize(preferred: PanelVisual["preferred"], cellWidth: number, gapX: number, grid: GridSize): PanelVisual["preferred"] {
  let factor = 1;
  while (
    preferred.w * factor * (cellWidth + gapX) - gapX < READABLE_WIDTH &&
    preferred.w * (factor + 1) <= grid.cols &&
    preferred.h * (factor + 1) <= grid.rows
  ) {
    factor += 1;
  }
  return { w: preferred.w * factor, h: preferred.h * factor };
}

function panelVisual(screen: ScreenRef, grid: GridSize, canvas: CanvasMetrics, readable = false): PanelVisual {
  const cell = gridCellSize(canvas.area, grid, canvas.gapX, canvas.gapY);
  const surface = surfaceFor(screen);
  const chromeHeight = surface?.chromeHeight?.(screen) ?? 42;
  const base: PanelPixelMetrics = {
    ...cell,
    gapX: canvas.gapX,
    gapY: canvas.gapY,
    chromeHeight,
    aspect: 1,
  };
  const wanted = preferredPanelSize(screen);
  const preferred = readable ? readableSize(wanted, cell.cellWidth, canvas.gapX, grid) : wanted;
  const explicit = surface?.contentAspect?.(screen) ?? surface?.pictureAspect?.(screen);
  const fallback = panelContentAspect(clampRect({ x: 0, y: 0, ...wanted }, grid), base);
  const aspect = explicit !== undefined && explicit > 0 ? explicit : fallback > 0 ? fallback : 1;
  const metrics: PanelPixelMetrics = { ...base, aspect };
  return {
    metrics,
    preferred,
    preferredArea: Math.max(1, contentPixels(clampRect({ x: 0, y: 0, ...preferred }, grid), base).width * contentPixels(clampRect({ x: 0, y: 0, ...preferred }, grid), base).height),
  };
}

function contentPixels(rect: CellRect, metrics: PanelPixelMetrics): { readonly width: number; readonly height: number } {
  return {
    width: rect.w * metrics.cellWidth + Math.max(0, rect.w - 1) * metrics.gapX,
    height: Math.max(1, rect.h * metrics.cellHeight + Math.max(0, rect.h - 1) * metrics.gapY - metrics.chromeHeight),
  };
}

function fillRatio(rect: CellRect, metrics: PanelPixelMetrics): number {
  const ratio = panelContentAspect(rect, metrics);
  if (!Number.isFinite(ratio) || ratio <= 0 || metrics.aspect <= 0) return 0;
  return Math.min(ratio / metrics.aspect, metrics.aspect / ratio);
}

function pictureArea(rect: CellRect, metrics: PanelPixelMetrics): number {
  const size = contentPixels(rect, metrics);
  return size.width * size.height * fillRatio(rect, metrics);
}

function sizeChoices(visual: PanelVisual, grid: GridSize, limit = 8, allowShrink = false): readonly SizeChoice[] {
  const choices: SizeChoice[] = [];
  for (let w = 1; w <= grid.cols; w++) {
    for (let h = 1; h <= grid.rows; h++) {
      if (!allowShrink && (w < visual.preferred.w || h < visual.preferred.h)) continue;
      const rect: CellRect = { x: 0, y: 0, w, h };
      const fill = fillRatio(rect, visual.metrics);
      if (fill <= 0) continue;
      const area = pictureArea(rect, visual.metrics);
      choices.push({ w, h, fill, pictureArea: area });
    }
  }
  choices.sort((a, b) => {
    const scoreA = a.fill * 100 + Math.min(1, a.pictureArea / visual.preferredArea) * 40;
    const scoreB = b.fill * 100 + Math.min(1, b.pictureArea / visual.preferredArea) * 40;
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (b.pictureArea !== a.pictureArea) return b.pictureArea - a.pictureArea;
    return b.w * b.h - a.w * a.h;
  });
  const top = choices.slice(0, limit);
  const preferred = choices.find((choice) => choice.w === visual.preferred.w && choice.h === visual.preferred.h);
  if (preferred !== undefined && !top.includes(preferred)) {
    if (top.length >= limit) top[top.length - 1] = preferred;
    else top.push(preferred);
  }
  return top;
}

function overlapsAny(rect: CellRect, occupied: readonly CellRect[]): boolean {
  return occupied.some((other) => rectsOverlap(rect, other));
}

function orderKey(grid: GridSize, x: number, y: number): number {
  return y * grid.cols + x;
}

function movementOf(previous: CellRect, next: CellRect): number {
  return Math.abs(next.x - previous.x) + Math.abs(next.y - previous.y) + 0.5 * (Math.abs(next.w - previous.w) + Math.abs(next.h - previous.h));
}

function canPackPreferred(
  grid: GridSize,
  items: readonly ArrangementItem[],
  fixed: readonly CellRect[],
): boolean {
  const placed: CellRect[] = [];
  const visit = (index: number, lastKey: number): boolean => {
    if (index === items.length) return true;
    const item = items[index];
    if (item === undefined) return true;
    const size = preferredPanelSize(item.screen);
    if (size.w > grid.cols || size.h > grid.rows) return false;
    for (let y = 0; y + size.h <= grid.rows; y++) {
      for (let x = 0; x + size.w <= grid.cols; x++) {
        const key = orderKey(grid, x, y);
        if (key < lastKey) continue;
        const rect: CellRect = { x, y, w: size.w, h: size.h };
        if (overlapsAny(rect, fixed) || overlapsAny(rect, placed)) continue;
        placed.push(rect);
        if (visit(index + 1, key)) return true;
        placed.pop();
      }
    }
    return false;
  };
  return visit(0, -1);
}

function scoreState(state: SearchState, totalArea: number): number {
  const filledFraction = totalArea > 0 ? state.filled / totalArea : 0;
  return state.minFill * 1_000_000 + state.fillSum * 100_000 + filledFraction * 1_000 - state.movement * 0.01;
}

function scoreComplete(state: SearchState, under: number, totalArea: number): number {
  return scoreState(state, totalArea) - under * 1_000_000_000;
}

function packOnGrid(
  grid: GridSize,
  items: readonly ArrangementItem[],
  fixedPanels: readonly FixedItem[],
  canvas: CanvasMetrics,
  beamWidth: number,
  sizeLimit: number,
  allowShrink = false,
  readable = false,
): ArrangementResult | undefined {
  if (items.length === 0) return undefined;
  const fixed = fixedPanels.map((panel) => panel.rect);
  const visuals = items.map((item) => panelVisual(item.screen, grid, canvas, readable));
  const choices = visuals.map((visual) => sizeChoices(visual, grid, sizeLimit, allowShrink));
  const fixedVisuals = fixedPanels.map((panel) => panelVisual(panel.screen, grid, canvas));
  const fixedFills = fixedPanels.map((panel, index) => {
    const visual = fixedVisuals[index];
    return visual === undefined ? 0 : fillRatio(panel.rect, visual.metrics);
  });
  const fixedFilled = fixedPanels.reduce((sum, panel, index) => {
    const visual = fixedVisuals[index];
    return sum + (visual === undefined ? 0 : pictureArea(panel.rect, visual.metrics));
  }, 0);
  const totalArea = Math.max(1, canvas.area.width * canvas.area.height);
  let states: SearchState[] = [
    {
      rects: [],
      lastKey: -1,
      movement: 0,
      minFill: fixedFills.length === 0 ? 1 : Math.min(1, ...fixedFills),
      fillSum: fixedFills.reduce((sum, fill) => sum + fill, 0),
      filled: fixedFilled,
    },
  ];

  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const visual = visuals[index];
    const sizes = choices[index];
    if (item === undefined || visual === undefined || sizes === undefined) return undefined;
    const next: SearchState[] = [];
    for (const state of states) {
      for (const choice of sizes) {
        const positions: { readonly rect: CellRect; readonly key: number; readonly move: number }[] = [];
        for (let y = 0; y + choice.h <= grid.rows; y++) {
          for (let x = 0; x + choice.w <= grid.cols; x++) {
            const key = orderKey(grid, x, y);
            if (key < state.lastKey) continue;
            const rect: CellRect = { x, y, w: choice.w, h: choice.h };
            if (overlapsAny(rect, fixed) || overlapsAny(rect, state.rects)) continue;
            positions.push({ rect, key, move: movementOf(item.previous, rect) });
          }
        }
        positions.sort((a, b) => a.move - b.move || a.key - b.key);
        for (const position of positions.slice(0, 10)) {
          next.push({
            rects: [...state.rects, position.rect],
            lastKey: position.key,
            movement: state.movement + position.move,
            minFill: Math.min(state.minFill, choice.fill),
            fillSum: state.fillSum + choice.fill,
            filled: state.filled + choice.pictureArea,
          });
        }
      }
    }
    if (next.length === 0) return undefined;
    next.sort((a, b) => scoreState(b, totalArea) - scoreState(a, totalArea));
    states = next.slice(0, beamWidth);
  }

  let best: { readonly score: number; readonly state: SearchState } | undefined;
  for (const state of states) {
    let under = 0;
    for (const fill of fixedFills) under += Math.max(0, 0.6 - fill);
    for (let index = 0; index < items.length; index++) {
      const visual = visuals[index];
      const rect = state.rects[index];
      if (visual === undefined || rect === undefined) continue;
      under += Math.max(0, 0.6 - fillRatio(rect, visual.metrics));
    }
    const score = scoreComplete(state, under, totalArea);
    if (best === undefined || score > best.score) best = { score, state };
  }
  if (best === undefined) return undefined;
  const rects = new Map<string, CellRect>();
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const rect = best.state.rects[index];
    if (item !== undefined && rect !== undefined) rects.set(item.id, rect);
  }
  if (rects.size !== items.length) return undefined;
  return { rects, score: best.score };
}

/**
 * Lays every auto-placed panel out together around the panels the user placed by hand. It picks the arrangement
 * with the most panel area filled by the picture, weighing all panels, keeps their order and keeps movement small.
 * When the grid has too few cells for the preferred shapes, it uses a finer grid instead of squashing panels.
 */
export function arrangeAutoPanels(layout: RoomLayout, options?: LayoutOptions): RoomLayout {
  const canvas = resolveMetrics(options);
  const fixedPanels = layout.panels.filter((panel) => panel.pinned);
  const autoPanels = layout.panels.filter((panel) => !panel.pinned);
  if (autoPanels.length === 0) return layout;
  const fixedRaw = fixedPanels.map((panel) => panel.rect);
  const fixedItems: FixedItem[] = fixedPanels.map((panel) => ({ screen: panel.screen, rect: panel.rect }));
  const items: ArrangementItem[] = autoPanels.map((panel) => ({
    id: panel.id,
    screen: panel.screen,
    previous: panel.rect,
  }));
  const baseGrid = layout.grid;
  const preferredTotal = autoPanels.reduce((sum, panel) => {
    const size = preferredPanelSize(panel.screen);
    return sum + size.w * size.h;
  }, 0);
  const baseCells = baseGrid.cols * baseGrid.rows;
  const fixedRight = fixedPanels.reduce((max, panel) => Math.max(max, panel.rect.x + panel.rect.w), 0);
  const fixedBottom = fixedPanels.reduce((max, panel) => Math.max(max, panel.rect.y + panel.rect.h), 0);

  let best: { readonly grid: GridSize; readonly result: ArrangementResult; readonly score: number } | undefined;
  const consider = (grid: GridSize, allowShrink = false): void => {
    const result =
      (allowShrink ? undefined : packOnGrid(grid, items, fixedItems, canvas, 24, 8, false, true)) ??
      packOnGrid(grid, items, fixedItems, canvas, 24, 8, allowShrink);
    if (result === undefined) return;
    const extra = Math.abs(grid.cols - baseGrid.cols) + Math.abs(grid.rows - baseGrid.rows);
    const score = result.score - extra * 0.001;
    if (best === undefined || score > best.score) {
      best = { grid, result, score };
    }
  };

  if (canPackPreferred(baseGrid, items, fixedRaw)) {
    consider(baseGrid);
  }
  if (best === undefined) {
    const maxCells = Math.min(
      MAX_GRID * MAX_GRID,
      Math.max(baseCells * 2, preferredTotal * 2),
    );
    const candidates: GridSize[] = [];
    for (let cols = 1; cols <= MAX_GRID; cols++) {
      for (let rows = 1; rows <= MAX_GRID; rows++) {
        if (cols < fixedRight || rows < fixedBottom) continue;
        if (cols * rows < baseCells || cols * rows > maxCells) continue;
        if (cols === baseGrid.cols && rows === baseGrid.rows) continue;
        const grid = { cols, rows };
        if (canPackPreferred(grid, items, fixedRaw)) candidates.push(grid);
      }
    }
    candidates.sort((a, b) => a.cols * a.rows - b.cols * b.rows || Math.abs(a.cols - baseGrid.cols) + Math.abs(a.rows - baseGrid.rows) - (Math.abs(b.cols - baseGrid.cols) + Math.abs(b.rows - baseGrid.rows)));
    for (const grid of candidates) consider(grid);
    if (best === undefined) {
      for (let cols = 1; cols <= MAX_GRID; cols++) {
        for (let rows = 1; rows <= MAX_GRID; rows++) {
          if (cols < fixedRight || rows < fixedBottom) continue;
          if (cols === baseGrid.cols && rows === baseGrid.rows) continue;
          if (cols * rows < baseCells) continue;
          consider({ cols, rows });
        }
      }
    }
    if (best === undefined) consider(baseGrid, true);
    if (best === undefined) consider(baseGrid);
  }
  if (best === undefined) return layout;

  let changed = best.grid.cols !== layout.grid.cols || best.grid.rows !== layout.grid.rows;
  const arranged = best.result;
  const panels = layout.panels.map((panel) => {
    if (panel.pinned) return panel;
    const rect = arranged.rects.get(panel.id);
    if (rect === undefined) return panel;
    if (rect.x === panel.rect.x && rect.y === panel.rect.y && rect.w === panel.rect.w && rect.h === panel.rect.h) return panel;
    changed = true;
    return { ...panel, rect, pinned: false };
  });
  if (!changed) return layout;
  return {
    grid: best.grid,
    panels,
    ...(layout.selectedId === undefined ? {} : { selectedId: layout.selectedId }),
  };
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
export function addPanel(layout: RoomLayout, screen: ScreenRef, id?: string, options?: LayoutOptions): RoomLayout {
  const existing = layout.panels.find((panel) => panel.screen.id === screen.id);
  if (existing !== undefined) return selectPanel(layout, existing.id);
  let panelId = id ?? nextPanelId(layout);
  if (layout.panels.some((panel) => panel.id === panelId)) panelId = nextPanelId(layout);
  const preferred = preferredPanelSize(screen);
  const template: CanvasPanel = {
    id: panelId,
    screen,
    rect: { x: 0, y: 0, w: Math.max(1, preferred.w), h: Math.max(1, preferred.h) },
    pinned: false,
  };
  // A new screen always gets a panel, even on a full canvas: an agent must never act on a phone nobody can see.
  const arranged = arrangeAutoPanels({ ...layout, panels: [...layout.panels, template] }, options);
  if (!arranged.panels.some((panel) => panel.id === panelId)) return layout;
  return { ...arranged, selectedId: panelId };
}

export function removePanel(layout: RoomLayout, panelId: string, options?: LayoutOptions): RoomLayout {
  const panels = layout.panels.filter((panel) => panel.id !== panelId);
  if (panels.length === layout.panels.length) return layout;
  const selectedId = layout.selectedId === panelId ? panels[0]?.id : layout.selectedId;
  const remaining: RoomLayout = {
    ...layout,
    panels,
    ...(selectedId === undefined ? {} : { selectedId }),
  };
  const arranged = arrangeAutoPanels(remaining, options);
  if (selectedId === undefined) return { grid: arranged.grid, panels: arranged.panels };
  return { ...arranged, selectedId };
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

/** The pixel sizes needed to keep a panel's content at the picture's shape. */
export interface PanelPixelMetrics {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly gapX: number;
  readonly gapY: number;
  readonly chromeHeight: number;
  /** Content width divided by content height. */
  readonly aspect: number;
}

/** The area the canvas grid fills, and the gaps between its cells, when laying panels out. */
export interface LayoutOptions {
  readonly area?: GridArea;
  readonly gapX?: number;
  readonly gapY?: number;
}

export interface CanvasMetrics {
  readonly area: GridArea;
  readonly gapX: number;
  readonly gapY: number;
}

/** A typical 1264 x 761 window with the activity list open: the grid is 872 x 667 px with 16 px gaps. */
export const DEFAULT_CANVAS_METRICS: CanvasMetrics = {
  area: { width: 872, height: 667 },
  gapX: 16,
  gapY: 16,
};

function resolveMetrics(options?: LayoutOptions): CanvasMetrics {
  return {
    area: options?.area ?? DEFAULT_CANVAS_METRICS.area,
    gapX: options?.gapX ?? DEFAULT_CANVAS_METRICS.gapX,
    gapY: options?.gapY ?? DEFAULT_CANVAS_METRICS.gapY,
  };
}

export interface GridCellSize {
  readonly cellWidth: number;
  readonly cellHeight: number;
}
export interface GridArea {
  readonly width: number;
  readonly height: number;
}

/** A rectangle in the grid's own pixels, from its top left corner. */
export interface GridRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The strip a grid must keep free at its bottom so no panel lies under a floating control in the corner.
 * The height is measured from the grid's bottom up to the control's top, and zero when no panel overlaps it.
 */
export function gridBottomReserve(
  panels: readonly Pick<CanvasPanel, "rect">[],
  grid: GridSize,
  area: GridArea,
  gapX: number,
  gapY: number,
  control: GridRect,
): number {
  if (panels.length === 0) return 0;
  const cell = gridCellSize(area, grid, gapX, gapY);
  const covered = panels.some(({ rect }) => {
    const left = rect.x * (cell.cellWidth + gapX);
    const right = left + rect.w * cell.cellWidth + Math.max(0, rect.w - 1) * gapX;
    const top = rect.y * (cell.cellHeight + gapY);
    const bottom = top + rect.h * cell.cellHeight + Math.max(0, rect.h - 1) * gapY;
    return left < control.right && right > control.left && top < control.bottom && bottom > control.top;
  });
  if (!covered) return 0;
  return Math.min(area.height, Math.max(0, Math.ceil(area.height - control.top)));
}

/** The size of one grid cell in pixels, from the area the grid fills and the gaps between cells. */
export function gridCellSize(area: GridArea, grid: GridSize, gapX: number, gapY: number): GridCellSize {
  const cols = Math.max(1, grid.cols);
  const rows = Math.max(1, grid.rows);
  return {
    cellWidth: Math.max(0, (area.width - gapX * (cols - 1)) / cols),
    cellHeight: Math.max(0, (area.height - gapY * (rows - 1)) / rows),
  };
}

/** The width divided by height of the area a panel leaves for its picture. */
export function panelContentAspect(rect: CellRect, metrics: PanelPixelMetrics): number {
  const width = rect.w * metrics.cellWidth + Math.max(0, rect.w - 1) * metrics.gapX;
  const height = rect.h * metrics.cellHeight + Math.max(0, rect.h - 1) * metrics.gapY - metrics.chromeHeight;
  return height > 0 ? width / height : width <= 0 ? 0 : Number.POSITIVE_INFINITY;
}

function aspectError(rect: CellRect, metrics: PanelPixelMetrics): number {
  const ratio = panelContentAspect(rect, metrics);
  if (!Number.isFinite(ratio) || metrics.aspect <= 0) return Number.POSITIVE_INFINITY;
  return Math.abs(ratio / metrics.aspect - 1);
}

function freeRect(rect: CellRect, grid: GridSize, others: readonly CellRect[]): boolean {
  if (!rectFits(rect, grid)) return false;
  return others.every((other) => !rectsOverlap(rect, other));
}

/**
 * Resizes a panel whose content must keep its own shape (a browser page or an app window). The dragged edge
 * leads, the other side follows the page's shape, and the panel stays inside the grid and clear of the others.
 */
export function aspectResizeRect(
  origin: CellRect,
  edge: ResizeEdge,
  dCols: number,
  dRows: number,
  grid: GridSize,
  others: readonly CellRect[],
  metrics: PanelPixelMetrics,
): CellRect {
  const wanted = resizeRectByEdge(origin, edge, dCols, dRows, grid);
  const horizontal = edge.includes("e") || edge.includes("w");
  const vertical = edge.includes("n") || edge.includes("s");
  const leadWidth =
    (horizontal && !vertical) || (horizontal && vertical && dCols !== 0 && dRows === 0);
  const leadHeight =
    (vertical && !horizontal) || (horizontal && vertical && dRows !== 0 && dCols === 0);

  const candidatesFor = (
    fixedWidth: number | undefined,
    fixedHeight: number | undefined,
  ): CellRect[] => {
    const result: CellRect[] = [];
    const widths = fixedWidth === undefined ? Array.from({ length: grid.cols }, (_, i) => i + 1) : [fixedWidth];
    const heights = fixedHeight === undefined ? Array.from({ length: grid.rows }, (_, i) => i + 1) : [fixedHeight];
    for (const w of widths) {
      for (const h of heights) {
        const x = edge.includes("w") ? origin.x + origin.w - w : origin.x;
        const y = edge.includes("n") ? origin.y + origin.h - h : origin.y;
        const rect: CellRect = { x, y, w, h };
        if (freeRect(rect, grid, others)) result.push(rect);
      }
    }
    return result;
  };

  const pick = (candidates: readonly CellRect[], mode: "lead-width" | "lead-height" | "both"): CellRect | undefined => {
    let best: { readonly rect: CellRect; readonly score: number } | undefined;
    for (const rect of candidates) {
      const error = aspectError(rect, metrics);
      const distance =
        mode === "lead-width"
          ? Math.abs(rect.w - wanted.w) * 0.01 + Math.abs(rect.h - wanted.h) * 0.001
          : mode === "lead-height"
            ? Math.abs(rect.h - wanted.h) * 0.01 + Math.abs(rect.w - wanted.w) * 0.001
            : Math.abs(rect.w - wanted.w) + Math.abs(rect.h - wanted.h);
      const score = error * 10000 + distance;
      if (best === undefined || score < best.score) best = { rect, score };
    }
    return best?.rect;
  };

  if (leadWidth) {
    const width = clamp(toInt(wanted.w, origin.w), 1, Math.max(1, grid.cols - (edge.includes("w") ? 0 : origin.x)));
    const candidateWidth = edge.includes("w")
      ? Math.min(width, origin.x + origin.w)
      : Math.min(width, grid.cols - origin.x);
    const leading = candidatesFor(candidateWidth, undefined);
    const picked = pick(leading, "lead-width");
    if (picked !== undefined) return picked;
  } else if (leadHeight) {
    const height = clamp(toInt(wanted.h, origin.h), 1, Math.max(1, grid.rows - (edge.includes("n") ? 0 : origin.y)));
    const candidateHeight = edge.includes("n")
      ? Math.min(height, origin.y + origin.h)
      : Math.min(height, grid.rows - origin.y);
    const leading = candidatesFor(undefined, candidateHeight);
    const picked = pick(leading, "lead-height");
    if (picked !== undefined) return picked;
  } else {
    const candidates = candidatesFor(undefined, undefined);
    const picked = pick(candidates, "both");
    if (picked !== undefined) return picked;
  }

  const fallback = pick(candidatesFor(undefined, undefined), "both");
  return fallback ?? origin;
}

/** Changes the grid size, then lays auto-placed panels out on it; pinned panels keep their rect. */
export function setGridSize(layout: RoomLayout, cols: number, rows: number, options?: LayoutOptions): RoomLayout {
  const grid = clampGrid({ cols, rows });
  if (grid.cols === layout.grid.cols && grid.rows === layout.grid.rows) return layout;
  const fixed: CanvasPanel[] = [];
  for (const panel of layout.panels) {
    if (!panel.pinned) continue;
    let rect = clampRect(panel.rect, grid);
    if (fixed.some((item) => rectsOverlap(rect, item.rect))) {
      const blocked = fixed.map((item) => item.rect);
      rect = nearestFreeRect(grid, blocked, rect) ?? rect;
    }
    fixed.push({ ...panel, rect });
  }
  const panels = layout.panels.map((panel) => {
    if (!panel.pinned) return panel;
    const updated = fixed.find((item) => item.id === panel.id);
    return updated ?? panel;
  });
  const base: RoomLayout = {
    grid,
    panels,
    ...(layout.selectedId === undefined ? {} : { selectedId: layout.selectedId }),
  };
  const arranged = arrangeAutoPanels(base, options);
  const selectedId =
    layout.selectedId !== undefined && arranged.panels.some((panel) => panel.id === layout.selectedId)
      ? layout.selectedId
      : undefined;
  if (selectedId === undefined) return { grid: arranged.grid, panels: arranged.panels };
  return { grid: arranged.grid, panels: arranged.panels, selectedId };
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
  return JSON.stringify({
    ...layout,
    panels: layout.panels.filter((panel) => surfaceFor(panel.screen)?.saved ?? false),
  });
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
