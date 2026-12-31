import { useMemo, useSyncExternalStore } from "react";
import {
  addPanel as addPanelToLayout,
  arrangeAutoPanels,
  DEFAULT_CANVAS_METRICS,
  followConnection as followConnectionInLayout,
  loadRoomLayout,
  movePanel as movePanelInLayout,
  removePanel as removePanelFromLayout,
  roomStorageKey,
  resizePanel as resizePanelInLayout,
  saveRoomLayout,
  selectPanel as selectPanelInLayout,
  setGridSize as setGridSizeInLayout,
  setPanelRect as setPanelRectInLayout,
  setPanelScreen as setPanelScreenInLayout,
  type CanvasMetrics,
  type CanvasPanel,
  type CellRect,
  type GridArea,
  type GridSize,
  type LayoutOptions,
  type RoomLayout,
} from "./layout";
import type { ScreenRef } from "./screens";
import { startedScreens } from "./started";

export interface CanvasRoomActions {
  /** Adds a panel for this screen, or selects it when the screen is already on the canvas. */
  readonly addPanel: (screen: ScreenRef) => void;
  readonly removePanel: (panelId: string) => void;
  readonly select: (panelId: string | undefined) => void;
  readonly movePanel: (panelId: string, x: number, y: number) => void;
  readonly resizePanel: (panelId: string, w: number, h: number) => void;
  readonly setPanelRect: (panelId: string, rect: CellRect) => void;
  readonly setGridSize: (cols: number, rows: number) => void;
  /** Reports the pixel area the grid fills, so auto layout can keep pictures at their best shape. */
  readonly setArea: (area: GridArea, gap: number) => void;
  /** Moves panels of a phone's old connection to its current serial. Starts nothing. */
  readonly followConnection: (isOldConnection: (deviceKey: string) => boolean, serial: string) => void;
  readonly setPanelScreen: (panelId: string, screen: ScreenRef) => void;
}

export interface CanvasRoomView extends CanvasRoomActions {
  readonly layout: RoomLayout;
  readonly panels: readonly CanvasPanel[];
  readonly grid: GridSize;
  readonly selectedId: string | undefined;
}

interface RoomStore {
  readonly getSnapshot: () => RoomLayout;
  readonly subscribe: (listener: () => void) => () => void;
  readonly actions: CanvasRoomActions;
}

const stores = new Map<string, RoomStore>();

export function browserStorage(): Storage | undefined {
  try {
    if (typeof window === "undefined") return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function createStore(roomId: string): RoomStore {
  const storage = browserStorage();
  let layout = loadRoomLayout(storage, roomId);
  let metrics: CanvasMetrics = DEFAULT_CANVAS_METRICS;
  const listeners = new Set<() => void>();
  const layoutOptions = (): LayoutOptions => ({
    area: metrics.area,
    gapX: metrics.gapX,
    gapY: metrics.gapY,
  });

  const update = (next: RoomLayout): void => {
    if (next === layout) return;
    layout = next;
    saveRoomLayout(storage, roomId, next);
    for (const listener of listeners) listener();
  };

  const actions: CanvasRoomActions = {
    addPanel: (screen) => {
      const wasStarted = startedScreens.has(screen.id);
      startedScreens.add(screen.id);
      const next = addPanelToLayout(layout, screen, undefined, layoutOptions());
      // A restored panel that is already selected must still redraw, or it keeps asking to be started.
      update(next === layout && !wasStarted ? { ...next } : next);
    },
    removePanel: (panelId) => update(removePanelFromLayout(layout, panelId, layoutOptions())),
    select: (panelId) => update(selectPanelInLayout(layout, panelId)),
    movePanel: (panelId, x, y) => update(movePanelInLayout(layout, panelId, x, y)),
    resizePanel: (panelId, w, h) => update(resizePanelInLayout(layout, panelId, w, h)),
    setPanelRect: (panelId, rect) => update(setPanelRectInLayout(layout, panelId, rect)),
    setGridSize: (cols, rows) => update(setGridSizeInLayout(layout, cols, rows, layoutOptions())),
    setArea: (area, gap) => {
      if (!(area.width > 0) || !(area.height > 0) || !(gap > 0)) return;
      const width = Math.round(area.width);
      const height = Math.round(area.height);
      const roundedGap = Math.round(gap);
      if (metrics.area.width === width && metrics.area.height === height && metrics.gapX === roundedGap) return;
      metrics = { area: { width, height }, gapX: roundedGap, gapY: roundedGap };
      update(arrangeAutoPanels(layout, layoutOptions()));
    },
    followConnection: (isOldConnection, serial) => update(followConnectionInLayout(layout, isOldConnection, serial)),
    setPanelScreen: (panelId, screen) => {
      startedScreens.add(screen.id);
      update(setPanelScreenInLayout(layout, panelId, screen));
    },
  };

  return {
    getSnapshot: () => layout,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    actions,
  };
}

function storeFor(roomId: string): RoomStore {
  const existing = stores.get(roomId);
  if (existing !== undefined) return existing;
  const created = createStore(roomId);
  stores.set(roomId, created);
  return created;
}

/** Deletes a room's saved layout. */
export function forgetRoom(roomId: string): void {
  stores.delete(roomId);
  try {
    browserStorage()?.removeItem(roomStorageKey(roomId));
  } catch {
    // Storage can be unavailable; the room is gone for this window.
  }
}

/**
 * The canvas room state, shared by the canvas and the sidebar. Layouts persist per room
 * in localStorage, like the app's other window preferences.
 */
export function useCanvasRoom(roomId: string): CanvasRoomView {
  const store = storeFor(roomId);
  const layout = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return useMemo(
    () => ({
      layout,
      panels: layout.panels,
      grid: layout.grid,
      selectedId: layout.selectedId,
      ...store.actions,
    }),
    [layout, store],
  );
}
