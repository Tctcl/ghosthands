import { describe, expect, it } from "vitest";
import {
  addPanel,
  aspectResizeRect,
  clampGrid,
  followConnection,
  DEFAULT_GRID,
  DEFAULT_ROOM_LAYOUT,
  gridBottomReserve,
  gridCellSize,
  loadRoomLayout,
  movePanel,
  nextPanelSelection,
  panelContentAspect,
  panelFillRatio,
  parseRoomLayout,
  preferredPanelSize,
  rectsOverlap,
  removePanel,
  resizePanel,
  resizeRectByEdge,
  ROOM_STORAGE_PREFIX,
  roomStorageKey,
  saveRoomLayout,
  selectPanel,
  serializeRoomLayout,
  setGridSize,
  setPanelRect,
  setPanelScreen,
  type CanvasPanel,
  type CanvasStorage,
  type GridSize,
  type PanelPixelMetrics,
  type RoomLayout,
} from "./layout";
import { appScreenRef, browserScreenRef, displayScreenRef, cameraScreenRef, switchScreenRef, type ScreenRef } from "./screens";

const PIXEL = displayScreenRef("PIXEL", "main", "Pixel 7 Pro");
const PIXEL_VIRTUAL = displayScreenRef("PIXEL", "virtual-1", "Pixel 7 Pro");
const PIXEL_FRONT = cameraScreenRef("PIXEL", "front", "Pixel 7 Pro");
const PIXEL_BACK = cameraScreenRef("PIXEL", "back", "Pixel 7 Pro");
const SWITCH = switchScreenRef("192.168.1.50", "Nintendo Switch");
const SWITCH_2 = switchScreenRef("192.168.1.51", "Nintendo Switch");

function panel(id: string, screen: ScreenRef, x: number, y: number, w: number, h: number, pinned = false): CanvasPanel {
  return { id, screen, rect: { x, y, w, h }, pinned };
}

function layoutOf(grid: GridSize, panels: readonly CanvasPanel[], selectedId?: string): RoomLayout {
  return { grid, panels, ...(selectedId === undefined ? {} : { selectedId }) };
}

function fakeStorage(initial: Record<string, string> = {}): CanvasStorage & { readonly values: Record<string, string> } {
  const values: Record<string, string> = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

function noOverlap(panels: readonly CanvasPanel[]): boolean {
  for (let i = 0; i < panels.length; i++) {
    for (let j = i + 1; j < panels.length; j++) {
      const a = panels[i];
      const b = panels[j];
      if (a !== undefined && b !== undefined && rectsOverlap(a.rect, b.rect)) return false;
    }
  }
  return true;
}

describe("grid basics", () => {
  it("starts with a 4 x 3 grid and no panels", () => {
    expect(DEFAULT_GRID).toEqual({ cols: 4, rows: 3 });
    expect(DEFAULT_ROOM_LAYOUT).toEqual({ grid: { cols: 4, rows: 3 }, panels: [] });
  });

  it("clamps grid sizes to whole cells in range", () => {
    expect(clampGrid({ cols: 0, rows: 99 })).toEqual({ cols: 1, rows: 8 });
    expect(clampGrid({ cols: 4.6, rows: 3.2 })).toEqual({ cols: 5, rows: 3 });
    expect(clampGrid({ cols: Number.NaN, rows: 2 })).toEqual({ cols: DEFAULT_GRID.cols, rows: 2 });
  });

  it("gives phone screens a taller preferred size and browser and app panels a wide one", () => {
    expect(preferredPanelSize(PIXEL)).toEqual({ w: 1, h: 2 });
    expect(preferredPanelSize(PIXEL_VIRTUAL)).toEqual({ w: 2, h: 1 });
    expect(preferredPanelSize(PIXEL_FRONT)).toEqual({ w: 1, h: 2 });
    expect(preferredPanelSize(PIXEL_BACK)).toEqual({ w: 1, h: 2 });
    expect(preferredPanelSize(SWITCH)).toEqual({ w: 2, h: 2 });
    expect(preferredPanelSize(browserScreenRef({ id: "browser-1", name: "Browser 1" }))).toEqual({ w: 3, h: 2 });
    expect(preferredPanelSize(browserScreenRef({ id: "browser-2", name: "Browser 2", own: "chrome" }))).toEqual({ w: 2, h: 1 });
    expect(preferredPanelSize(appScreenRef({ id: "app-1", name: "Notes" }))).toEqual({ w: 3, h: 2 });
  });
});

describe("keeping panels clear of the grid buttons", () => {
  const area = { width: 872, height: 667 };
  const grid: GridSize = { cols: 4, rows: 3 };
  const gap = 16;
  const buttons = { left: 560, right: 872, top: 635, bottom: 669 };

  it("keeps only the height needed at the bottom when a panel reaches the corner under the buttons", () => {
    const corner = [panel("corner", PIXEL, 3, 1, 1, 2)];
    expect(gridBottomReserve(corner, grid, area, gap, gap, buttons)).toBe(32);
  });

  it("leaves the grid alone when the panel is away from the buttons", () => {
    const left = [panel("left", PIXEL, 0, 1, 1, 2)];
    expect(gridBottomReserve(left, grid, area, gap, gap, buttons)).toBe(0);
    const top = [panel("top", PIXEL, 3, 0, 1, 1)];
    expect(gridBottomReserve(top, grid, area, gap, gap, buttons)).toBe(0);
    expect(gridBottomReserve([], grid, area, gap, gap, buttons)).toBe(0);
  });

  it("follows taller buttons when Many phones wraps them at a narrow width", () => {
    const corner = [panel("corner", PIXEL, 3, 1, 1, 2)];
    const wrapped = { left: 560, right: 872, top: 593, bottom: 669 };
    expect(gridBottomReserve(corner, grid, area, gap, gap, wrapped)).toBe(74);
  });

  it("clears a panel that reaches under the buttons in a shorter bottom row", () => {
    const tall: GridSize = { cols: 4, rows: 8 };
    const secondLast = { x: 3, y: 6, w: 1, h: 1 };
    const lower = { x: 3, y: 7, w: 1, h: 1 };
    const buttonsHigh = { left: 560, right: 872, top: 575, bottom: 669 };
    expect(gridBottomReserve([{ rect: secondLast }], tall, area, gap, gap, buttonsHigh)).toBe(92);
    expect(gridBottomReserve([{ rect: lower }], tall, area, gap, gap, buttonsHigh)).toBe(92);
  });
});

describe("keeping a picture panel's shape when resized", () => {
  const area = { width: 1048, height: 806 };
  const grid: GridSize = { cols: 4, rows: 3 };
  const gap = 16;
  const cells = gridCellSize(area, grid, gap, gap);
  const metrics: PanelPixelMetrics = {
    ...cells,
    gapX: gap,
    gapY: gap,
    chromeHeight: 42,
    aspect: 1280 / 800,
  };

  it("measures the pixels of a grid cell and the shape of a panel's content", () => {
    expect(cells).toEqual({ cellWidth: 250, cellHeight: 258 });
    const shape = panelContentAspect({ x: 0, y: 0, w: 3, h: 2 }, metrics);
    expect(shape).toBeCloseTo(1.6, 1);
  });

  it("keeps the shape when one edge is dragged", () => {
    const origin = { x: 0, y: 0, w: 3, h: 2 };
    expect(aspectResizeRect(origin, "e", 1, 0, grid, [], metrics)).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    expect(aspectResizeRect(origin, "s", 0, 1, grid, [], metrics)).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    expect(aspectResizeRect(origin, "se", 1, 0, grid, [], metrics)).toEqual({ x: 0, y: 0, w: 4, h: 3 });
  });

  it("stops before another panel and stays inside the grid", () => {
    const origin = { x: 0, y: 0, w: 3, h: 2 };
    const other = { x: 3, y: 0, w: 1, h: 3 };
    expect(aspectResizeRect(origin, "e", 1, 0, grid, [other], metrics)).toEqual(origin);
  });

  it("keeps the opposite edge fixed when pulling a west or north edge", () => {
    const origin = { x: 1, y: 1, w: 2, h: 1 };
    const pulled = aspectResizeRect(origin, "nw", -1, -1, grid, [], metrics);
    expect(pulled.x + pulled.w).toBe(origin.x + origin.w);
    expect(pulled.y + pulled.h).toBe(origin.y + origin.h);
    expect(pulled.x).toBeGreaterThanOrEqual(0);
    expect(pulled.y).toBeGreaterThanOrEqual(0);
  });
});

describe("auto placement", () => {
  it("places a new phone screen at the top left, selected and auto-placed", () => {
    const next = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    expect(next.panels).toHaveLength(1);
    expect(next.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    expect(next.panels[0]?.pinned).toBe(false);
    expect(next.selectedId).toBe(next.panels[0]?.id);
  });

  it("selects the existing panel instead of adding the same screen twice", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    layout = addPanel(layout, PIXEL_VIRTUAL);
    layout = selectPanel(layout, layout.panels[0]?.id);
    const again = addPanel(layout, PIXEL);
    expect(again.panels).toHaveLength(2);
    expect(again.selectedId).toBe(layout.panels[0]?.id);
  });

  it("fills free cells without disturbing existing panels and never overlaps", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    layout = addPanel(layout, SWITCH);
    layout = addPanel(layout, PIXEL_BACK);
    layout = addPanel(layout, PIXEL_VIRTUAL);
    expect(layout.panels).toHaveLength(4);
    expect(noOverlap(layout.panels)).toBe(true);
    const byScreen = new Map(layout.panels.map((item) => [item.screen.id, item.rect]));
    expect(byScreen.get(PIXEL.id)).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    expect(byScreen.get(SWITCH.id)).toEqual({ x: 1, y: 0, w: 2, h: 2 });
    expect(byScreen.get(PIXEL_BACK.id)).toEqual({ x: 3, y: 0, w: 1, h: 2 });
    expect(byScreen.get(PIXEL_VIRTUAL.id)).toEqual({ x: 0, y: 2, w: 2, h: 1 });
  });

  it("shrinks auto-placed panels to make room when free cells are too small", () => {
    let layout = addPanel(layoutOf({ cols: 3, rows: 2 }, []), SWITCH);
    layout = addPanel(layout, PIXEL);
    expect(layout.panels).toHaveLength(2);
    expect(noOverlap(layout.panels)).toBe(true);
  });

  it("never moves or shrinks a panel the user placed by hand", () => {
    const pinned = panel("pinned", PIXEL, 0, 0, 1, 2, true);
    let layout = layoutOf({ cols: 3, rows: 2 }, [pinned]);
    layout = addPanel(layout, PIXEL_BACK);
    expect(layout.panels.find((item) => item.id === "pinned")?.rect).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    expect(layout.panels.find((item) => item.id === "pinned")?.pinned).toBe(true);
    expect(layout.panels).toHaveLength(2);
    expect(noOverlap(layout.panels)).toBe(true);
  });

  it("shrinks a larger auto-placed panel before leaving the new panel small", () => {
    const autoSwitch = panel("auto", SWITCH, 1, 0, 2, 2, false);
    const autoMain = panel("main", PIXEL, 0, 0, 1, 2, false);
    let layout = layoutOf({ cols: 4, rows: 2 }, [autoMain, autoSwitch]);
    layout = addPanel(layout, SWITCH_2);
    expect(layout.panels).toHaveLength(3);
    expect(noOverlap(layout.panels)).toBe(true);
    const added = layout.panels.find((item) => item.screen.id === SWITCH_2.id);
    expect(added?.screen.id).toBe(SWITCH_2.id);
    // The finer grid gives every panel its preferred shape instead of squashing one.
    expect(layout.panels.find((item) => item.id === "auto")?.rect).toEqual({ x: 2, y: 0, w: 2, h: 2 });
    expect(layout.grid.cols * layout.grid.rows).toBeGreaterThanOrEqual(10);
  });
});

describe("a full canvas", () => {
  it("uses a finer grid instead of squashing a new screen when the pinned panel fills the grid", () => {
    const full = layoutOf({ cols: 4, rows: 3 }, [panel("panel-1", PIXEL, 0, 0, 4, 3, true)]);
    const next = addPanel(full, SWITCH);
    expect(next.panels.map((item) => item.screen.id)).toEqual([PIXEL.id, SWITCH.id]);
    expect(next.selectedId).toBe(next.panels[1]?.id);
    expect(next.grid.cols * next.grid.rows).toBeGreaterThan(full.grid.cols * full.grid.rows);
    expect(next.panels.find((item) => item.id === "panel-1")?.rect).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    expect(noOverlap(next.panels)).toBe(true);
  });

  it("grows the grid when every cell is taken", () => {
    const full = layoutOf({ cols: 1, rows: 1 }, [panel("panel-1", PIXEL, 0, 0, 1, 1, true)]);
    const next = addPanel(full, SWITCH);
    expect(next.panels).toHaveLength(2);
    expect(noOverlap(next.panels)).toBe(true);
  });
});

describe("moving and resizing", () => {
  it("snaps moves to the grid and pins the panel", () => {
    const start = layoutOf({ cols: 4, rows: 3 }, [panel("a", PIXEL, 0, 0, 1, 2)]);
    const moved = movePanel(start, "a", 2, 1);
    expect(moved.panels[0]?.rect).toEqual({ x: 2, y: 1, w: 1, h: 2 });
    expect(moved.panels[0]?.pinned).toBe(true);
  });

  it("clamps a drag to the grid edges", () => {
    const start = layoutOf({ cols: 4, rows: 3 }, [panel("a", PIXEL, 0, 0, 1, 2)]);
    expect(movePanel(start, "a", 9, 9).panels[0]?.rect).toEqual({ x: 3, y: 1, w: 1, h: 2 });
    expect(movePanel(start, "a", -5, -5).panels[0]?.rect).toEqual({ x: 0, y: 0, w: 1, h: 2 });
  });

  it("collides into the nearest free cell instead of overlapping", () => {
    const start = layoutOf({ cols: 4, rows: 3 }, [
      panel("a", PIXEL, 0, 0, 1, 2),
      panel("b", PIXEL_BACK, 2, 0, 1, 2),
    ]);
    const moved = movePanel(start, "a", 2, 0);
    expect(moved.panels[0]?.rect).toEqual({ x: 1, y: 0, w: 1, h: 2 });
    expect(noOverlap(moved.panels)).toBe(true);
  });

  it("keeps a panel in place when every nearby cell is blocked", () => {
    const start = layoutOf({ cols: 1, rows: 1 }, [
      panel("a", PIXEL, 0, 0, 1, 1),
      panel("b", PIXEL_BACK, 0, 0, 1, 1),
    ]);
    const moved = movePanel(start, "a", 0, 0);
    expect(moved.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it("resizes within the grid and clamps to the largest free size", () => {
    const start = layoutOf({ cols: 4, rows: 3 }, [
      panel("a", PIXEL, 0, 0, 1, 1),
      panel("b", PIXEL_BACK, 2, 0, 1, 1),
    ]);
    const resized = resizePanel(start, "a", 9, 9);
    expect(resized.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 2, h: 3 });
    expect(resized.panels[0]?.pinned).toBe(true);
    expect(noOverlap(resized.panels)).toBe(true);
  });

  it("cannot resize over another panel and keeps a minimum of one cell", () => {
    const start = layoutOf({ cols: 2, rows: 2 }, [
      panel("a", PIXEL, 0, 0, 1, 1),
      panel("b", PIXEL_BACK, 1, 0, 1, 2),
    ]);
    const resized = resizePanel(start, "a", 4, 4);
    expect(resized.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 1, h: 2 });
  });

  it("returns the same layout for an unknown panel", () => {
    const start = layoutOf({ cols: 2, rows: 2 }, []);
    expect(movePanel(start, "missing", 1, 1)).toBe(start);
    expect(resizePanel(start, "missing", 1, 1)).toBe(start);
  });
});

describe("grid size changes", () => {
  it("reflows auto-placed panels but leaves pinned panels where the user put them", () => {
    const pinned = panel("pinned", PIXEL, 3, 2, 1, 1, true);
    const auto = panel("auto", SWITCH, 2, 2, 2, 1, false);
    const layout = layoutOf({ cols: 4, rows: 3 }, [pinned, auto], "pinned");
    const next = setGridSize(layout, 6, 4);
    expect(next.grid).toEqual({ cols: 6, rows: 4 });
    expect(next.selectedId).toBe("pinned");
    expect(next.panels.find((item) => item.id === "pinned")?.rect).toEqual({ x: 3, y: 2, w: 1, h: 1 });
    // The auto panel now has the room for a fuller picture.
    const moved = next.panels.find((item) => item.id === "auto");
    expect(moved?.rect.w).toBeGreaterThanOrEqual(2);
    expect(moved?.rect.h).toBeGreaterThanOrEqual(2);
    expect(noOverlap(next.panels)).toBe(true);
  });

  it("clamps pinned panels and refits auto panels, with a finer grid when needed", () => {
    const pinned = panel("pinned", PIXEL, 3, 2, 2, 1, true);
    const auto = panel("auto", PIXEL_BACK, 0, 0, 1, 2, false);
    const layout = layoutOf({ cols: 4, rows: 3 }, [pinned, auto]);
    const next = setGridSize(layout, 2, 2);
    expect(next.panels).toHaveLength(2);
    expect(noOverlap(next.panels)).toBe(true);
    for (const item of next.panels) {
      expect(item.rect.x + item.rect.w).toBeLessThanOrEqual(next.grid.cols);
      expect(item.rect.y + item.rect.h).toBeLessThanOrEqual(next.grid.rows);
    }
    expect(panelFillRatio(PIXEL_BACK, next.panels.find((item) => item.id === "auto")?.rect ?? { x: 0, y: 0, w: 1, h: 2 }, next.grid)).toBeGreaterThanOrEqual(0.6);
  });

  it("ignores an unchanged grid size", () => {
    const layout = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    expect(setGridSize(layout, 4, 3)).toBe(layout);
  });
});

describe("selection, removal and source changes", () => {
  it("removes a panel and moves the selection to a remaining panel", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    layout = addPanel(layout, PIXEL_VIRTUAL);
    const first = layout.panels[0];
    const second = layout.panels[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) return;
    const next = removePanel(selectPanel(layout, first.id), first.id);
    expect(next.panels.map((item) => item.id)).toEqual([second.id]);
    expect(next.selectedId).toBe(second.id);
    const empty = removePanel(next, second.id);
    expect(empty.panels).toEqual([]);
    expect(empty.selectedId).toBeUndefined();
  });

  it("switches a panel's screen in place and selects an existing panel instead of duplicating", () => {
    const layout = layoutOf({ cols: 4, rows: 3 }, [
      panel("a", PIXEL_FRONT, 0, 0, 1, 2, true),
      panel("b", PIXEL_BACK, 1, 0, 1, 2, false),
    ]);
    const changed = setPanelScreen(layout, "a", PIXEL);
    expect(changed.panels[0]?.screen).toEqual(PIXEL);
    expect(changed.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    const duplicate = setPanelScreen(layout, "a", PIXEL_BACK);
    expect(duplicate.panels[0]?.screen.id).toBe(PIXEL_FRONT.id);
    expect(duplicate.selectedId).toBe("b");
  });

  it("moves the selection with arrow keys by direction", () => {
    const layout = layoutOf({ cols: 3, rows: 2 }, [
      panel("a", PIXEL, 0, 0, 1, 1),
      panel("b", PIXEL_BACK, 1, 0, 1, 1),
      panel("c", PIXEL_FRONT, 0, 1, 1, 1),
    ], "a");
    expect(nextPanelSelection(layout, "right")).toBe("b");
    expect(nextPanelSelection(layout, "down")).toBe("c");
    expect(nextPanelSelection(layout, "left")).toBeUndefined();
    expect(nextPanelSelection(layout, "up")).toBeUndefined();
    expect(nextPanelSelection(layout, "right")).toBe("b");
    const fromB = layoutOf(layout.grid, layout.panels, "b");
    expect(nextPanelSelection(fromB, "left")).toBe("a");
    expect(nextPanelSelection(layoutOf(layout.grid, layout.panels), "right")).toBe("a");
    expect(nextPanelSelection(layoutOf(layout.grid, []), "right")).toBeUndefined();
  });
});

describe("automatic layout of panels nobody moved", () => {
  const BROWSER_1 = browserScreenRef({ id: "browser-1", name: "Browser 1" });
  const BROWSER_2 = browserScreenRef({ id: "browser-2", name: "Browser 2" });
  const BROWSER_3 = browserScreenRef({ id: "browser-3", name: "Browser 3" });
  const BROWSER_4 = browserScreenRef({ id: "browser-4", name: "Browser 4" });
  const APP = appScreenRef({ id: "app-1", name: "Notes" });
  const options = { area: { width: 872, height: 667 }, gapX: 16, gapY: 16 };
  const small = { area: { width: 608, height: 546 }, gapX: 16, gapY: 16 };

  function fills(layout: RoomLayout, config = options): number[] {
    return layout.panels.map((panel) => panelFillRatio(panel.screen, panel.rect, layout.grid, config));
  }

  function expectGood(layout: RoomLayout, config = options): void {
    expect(noOverlap(layout.panels)).toBe(true);
    expect(fills(layout, config).every((fill) => fill >= 0.6)).toBe(true);
  }

  function addBrowsers(count: number, config = options): RoomLayout {
    const refs = [BROWSER_1, BROWSER_2, BROWSER_3, BROWSER_4];
    let layout = DEFAULT_ROOM_LAYOUT;
    for (let index = 0; index < count; index++) {
      layout = addPanel(layout, refs[index] ?? BROWSER_1, undefined, config);
    }
    return layout;
  }

  it("keeps one browser wide and well filled", () => {
    const one = addBrowsers(1);
    expect(one.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expectGood(one);
  });

  it("lays out 1, 2, 3 and 4 browsers together without a sliver", () => {
    for (const count of [1, 2, 3, 4]) {
      const layout = addBrowsers(count);
      expect(layout.panels).toHaveLength(count);
      expectGood(layout);
    }
  });

  it("grows the grid when two or more browsers share the canvas", () => {
    for (const count of [2, 3, 4]) {
      const layout = addBrowsers(count);
      expect(layout.grid.cols * layout.grid.rows).toBeGreaterThan(DEFAULT_GRID.cols * DEFAULT_GRID.rows);
    }
  });

  it("keeps a browser and a phone both full", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, BROWSER_1, undefined, options);
    layout = addPanel(layout, PIXEL, undefined, options);
    expectGood(layout);
    const browser = layout.panels.find((panel) => panel.screen.id === BROWSER_1.id);
    const phone = layout.panels.find((panel) => panel.screen.id === PIXEL.id);
    expect((browser?.rect.w ?? 0) > (browser?.rect.h ?? 0)).toBe(true);
    expect((phone?.rect.h ?? 0) > (phone?.rect.w ?? 0)).toBe(true);
  });

  it("keeps two phones and a browser full and in order", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL, undefined, options);
    layout = addPanel(layout, PIXEL_BACK, undefined, options);
    layout = addPanel(layout, BROWSER_1, undefined, options);
    expectGood(layout);
    expect(layout.panels.map((panel) => panel.screen.id)).toEqual([PIXEL.id, PIXEL_BACK.id, BROWSER_1.id]);
    const keys = layout.panels.map((panel) => panel.rect.y * layout.grid.cols + panel.rect.x);
    expect(keys).toEqual([...keys].toSorted((a, b) => a - b));
  });

  it("expands the first browser again when the second closes", () => {
    let layout = addBrowsers(2);
    const second = layout.panels.find((panel) => panel.screen.id === BROWSER_2.id);
    expect(second).toBeDefined();
    layout = removePanel(layout, second?.id ?? "", options);
    expect(layout.panels).toHaveLength(1);
    expectGood(layout);
    const browser = layout.panels[0];
    expect(browser?.rect.w).toBeGreaterThanOrEqual(3);
    expect(browser?.rect.h).toBeGreaterThanOrEqual(2);
  });

  it("leaves a pinned panel exactly where it is while the others arrange around it", () => {
    const pinned = panel("pinned", PIXEL, 1, 0, 1, 2, true);
    let layout = layoutOf(DEFAULT_GRID, [pinned], "pinned");
    layout = addPanel(layout, BROWSER_1, undefined, options);
    layout = addPanel(layout, BROWSER_2, undefined, options);
    expect(layout.panels.find((panel) => panel.id === "pinned")?.rect).toEqual({ x: 1, y: 0, w: 1, h: 2 });
    expectGood(layout);
  });

  it("also arranges well in a small window", () => {
    let layout = addPanel(DEFAULT_ROOM_LAYOUT, BROWSER_1, undefined, small);
    layout = addPanel(layout, BROWSER_2, undefined, small);
    layout = addPanel(layout, APP, undefined, small);
    expect(layout.panels).toHaveLength(3);
    expectGood(layout, small);
  });
});

describe("per-room storage", () => {
  it("saves and loads each room under its own key", () => {
    const storage = fakeStorage();
    const studio = addPanel(DEFAULT_ROOM_LAYOUT, PIXEL);
    const work = addPanel(layoutOf({ cols: 2, rows: 2 }, []), SWITCH);
    saveRoomLayout(storage, "studio", studio);
    saveRoomLayout(storage, "work", work);
    expect(roomStorageKey("studio")).toBe(`${ROOM_STORAGE_PREFIX}studio`);
    expect(Object.keys(storage.values).toSorted()).toEqual(["ghosthands.canvas.studio", "ghosthands.canvas.work"]);
    expect(loadRoomLayout(storage, "studio")).toEqual(studio);
    expect(loadRoomLayout(storage, "work")).toEqual(work);
    expect(loadRoomLayout(storage, "missing")).toEqual(DEFAULT_ROOM_LAYOUT);
  });

  it("round-trips through serialisation", () => {
    const layout = addPanel(layoutOf({ cols: 5, rows: 4 }, []), SWITCH);
    const parsed = parseRoomLayout(serializeRoomLayout(layout));
    expect(parsed).toEqual(layout);
  });

  it("tolerates malformed stored layouts", () => {
    expect(parseRoomLayout(null)).toEqual(DEFAULT_ROOM_LAYOUT);
    expect(parseRoomLayout("")).toEqual(DEFAULT_ROOM_LAYOUT);
    expect(parseRoomLayout("{bad json")).toEqual(DEFAULT_ROOM_LAYOUT);
    expect(parseRoomLayout("[]")).toEqual(DEFAULT_ROOM_LAYOUT);
    expect(parseRoomLayout(JSON.stringify({
      grid: { cols: 99, rows: 0 },
      panels: [
        { id: "ok", screen: PIXEL, rect: { x: 0, y: 0, w: 1, h: 2 }, pinned: true },
        { id: "bad-screen", screen: { id: "x" }, rect: { x: 1, y: 0, w: 1, h: 1 } },
        { id: "bad-rect", screen: PIXEL_VIRTUAL, rect: { x: 0, y: 0, w: 0, h: 1 } },
        { id: "overlap", screen: PIXEL_BACK, rect: { x: 0, y: 0, w: 1, h: 1 } },
        { id: "duplicate-screen", screen: PIXEL, rect: { x: 2, y: 0, w: 1, h: 1 } },
      ],
      selectedId: "missing",
    }))).toEqual({
      grid: { cols: 8, rows: 1 },
      panels: [{ id: "ok", screen: PIXEL, rect: { x: 0, y: 0, w: 1, h: 1 }, pinned: true }],
    });
  });

  describe("resizeRectByEdge", () => {
    const grid: GridSize = { cols: 4, rows: 4 };
    const origin = { x: 1, y: 1, w: 2, h: 2 };

    it("grows the east and south edges without moving the origin", () => {
      expect(resizeRectByEdge(origin, "e", 1, 0, grid)).toEqual({ x: 1, y: 1, w: 3, h: 2 });
      expect(resizeRectByEdge(origin, "se", 1, 1, grid)).toEqual({ x: 1, y: 1, w: 3, h: 3 });
    });

    it("moves the origin when the west or north edge is pulled", () => {
      expect(resizeRectByEdge(origin, "w", -1, 0, grid)).toEqual({ x: 0, y: 1, w: 3, h: 2 });
      expect(resizeRectByEdge(origin, "n", 0, -1, grid)).toEqual({ x: 1, y: 0, w: 2, h: 3 });
    });

    it("keeps at least one cell when an edge is pushed past the opposite side", () => {
      expect(resizeRectByEdge(origin, "w", 5, 0, grid)).toEqual({ x: 2, y: 1, w: 1, h: 2 });
      expect(resizeRectByEdge(origin, "n", 0, 5, grid)).toEqual({ x: 1, y: 2, w: 2, h: 1 });
    });

    it("stays inside the grid", () => {
      expect(resizeRectByEdge(origin, "se", 9, 9, grid)).toEqual({ x: 1, y: 1, w: 3, h: 3 });
      expect(resizeRectByEdge(origin, "nw", -9, -9, grid)).toEqual({ x: 0, y: 0, w: 3, h: 3 });
    });
  });

  describe("setPanelRect", () => {
    it("places a panel at the requested rect and pins it", () => {
      const start = layoutOf({ cols: 4, rows: 4 }, [panel("a", PIXEL, 0, 0, 1, 1)]);
      const next = setPanelRect(start, "a", { x: 1, y: 1, w: 2, h: 2 });
      expect(next.panels[0]).toEqual({ id: "a", screen: PIXEL, rect: { x: 1, y: 1, w: 2, h: 2 }, pinned: true });
    });

    it("rejects a rect that would overlap another panel", () => {
      const start = layoutOf({ cols: 4, rows: 4 }, [
        panel("a", PIXEL, 0, 0, 1, 1),
        panel("b", PIXEL_VIRTUAL, 2, 0, 1, 1),
      ]);
      const next = setPanelRect(start, "a", { x: 0, y: 0, w: 3, h: 1 });
      expect(next).toBe(start);
    });

    it("clamps a rect that runs past the grid", () => {
      const start = layoutOf({ cols: 4, rows: 4 }, [panel("a", PIXEL, 2, 2, 1, 1)]);
      const next = setPanelRect(start, "a", { x: 2, y: 2, w: 9, h: 9 });
      expect(next.panels[0]?.rect).toEqual({ x: 0, y: 0, w: 4, h: 4 });
    });
  });

  it("survives storage that throws", () => {
    const broken: CanvasStorage = {
      getItem: () => {
        throw new Error("unavailable");
      },
      setItem: () => {
        throw new Error("unavailable");
      },
    };
    expect(loadRoomLayout(broken, "studio")).toEqual(DEFAULT_ROOM_LAYOUT);
    expect(() => saveRoomLayout(broken, "studio", addPanel(DEFAULT_ROOM_LAYOUT, PIXEL))).not.toThrow();
  });
});

describe("followConnection", () => {
  const usb = displayScreenRef("PIXEL", "main", "Pixel 7 Pro");
  const wifi = displayScreenRef("adb-PIXEL-x._adb-tls-connect._tcp", "main", "Pixel 7 Pro");
  const isUsb = (deviceKey: string) => deviceKey === "PIXEL";

  it("keeps the panel's place when the phone comes back over Wi-Fi", () => {
    const layout: RoomLayout = { grid: DEFAULT_GRID, panels: [panel("a", usb, 0, 0, 3, 3, true)], selectedId: "a" };
    const moved = followConnection(layout, isUsb, wifi.deviceKey);
    expect(moved.panels).toEqual([panel("a", wifi, 0, 0, 3, 3, true)]);
    expect(moved.selectedId).toBe("a");
  });

  it("drops the old panel when the new connection already has one, and leaves other phones alone", () => {
    const panels = [panel("a", usb, 0, 0, 3, 3), panel("b", wifi, 3, 0, 1, 2), panel("c", SWITCH, 3, 2, 1, 1)];
    const moved = followConnection({ grid: DEFAULT_GRID, panels }, isUsb, wifi.deviceKey);
    expect(moved.panels.map((item) => item.id)).toEqual(["b", "c"]);
  });
});

describe("readable panels", () => {
  it("gives a camera more cells on a fine grid, so its buttons fit", () => {
    const area = { width: 1_152, height: 668 };
    const options = { area, gapX: 12, gapY: 12 };
    const camera = { id: "phone#cam-front", deviceKey: "phone", kind: "front-cam", title: "Front camera", subtitle: "Phone" } as const;
    const width = (grid: GridSize): number => {
      const rect = addPanel({ grid, panels: [] }, camera, undefined, options).panels[0]?.rect;
      const cell = gridCellSize(area, grid, 12, 12);
      return rect === undefined ? 0 : rect.w * cell.cellWidth + (rect.w - 1) * 12;
    };
    expect(width({ cols: 8, rows: 4 })).toBeGreaterThan(240);
    expect(width({ cols: 8, rows: 8 })).toBeGreaterThan(240);
    expect(width({ cols: 4, rows: 3 })).toBeGreaterThan(200);
  });
});
