import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PermissionPrompt } from "../../../shared/agents.js";
import type { CameraFacing } from "../../../shared/camera.js";
import type { DoctorTarget } from "../../../shared/devices.js";
import { displayName, isReady } from "../../../shared/devices.js";
import { MAIN_DISPLAY, type BroadcastInput } from "../../../shared/screen.js";
import type { AppSettings } from "../../../shared/settings.js";
import { cameraSettingsFor, loadCameraPrefs } from "../cameraPrefs";
import type { ScreenGameProps } from "../GameOverlay";
import { Icon } from "../Icons";
import { PermissionDialog } from "../PermissionDialog";
import type { AgentsView } from "../useAgents";
import type { DualCameraView } from "../useDualCamera";
import { useControl } from "../useControl";
import { useDevices } from "../useDevices";
import { GridIcon, MonitorIcon } from "./CanvasIcons";
import {
  aspectResizeRect,
  gridBottomReserve,
  gridCellSize,
  MAX_GRID,
  MIN_GRID,
  movePanel as movePanelInLayout,
  nextPanelSelection,
  resizeRectByEdge,
  setPanelRect as setPanelRectInLayout,
  type CanvasDirection,
  type CellRect,
  type ResizeEdge,
} from "./layout";
import { PanelFrame } from "./PanelFrame";
import { missingSurface, surfaceFor } from "../surfaces";
import {
  SurfaceServicesProvider,
  type PanelPrompt,
  type PanelSourceTarget,
  type SurfaceServices,
} from "../surfaces/services";
import {
  cameraScreenRef,
  displayForScreenRef,
  displayScreenRef,
  facingForScreenRef,
  isDualCameraScreenRef,
} from "./screens";
import { agentPointKey, useAgentPoints } from "./useAgentPoints";
import { useAudioRouting } from "./useAudioRouting";
import { browserStorage, useCanvasRoom } from "./useCanvasRoom";
import { doctorTargetKey, useDoctorWarnings } from "./useDoctorWarnings";
import { useDevicePins } from "../workspace/useDevicePins";
import type { DeviceLook } from "../../../shared/looks.js";
import "../styles/canvas.css";

/** "Many phones" as the canvas shows it. */
export interface CanvasMany {
  /** Screen ids of the ticked panels. */
  readonly picked: ReadonlySet<string>;
  readonly onToggle: (screenId: string) => void;
  /** Set while the user's input goes to every ticked screen. */
  readonly onBroadcast: ((input: BroadcastInput) => void) | undefined;
}

export interface CanvasProps {
  readonly roomId: string;
  readonly agents: AgentsView;
  /** Remembered looks keyed by device serial. */
  readonly looks: Readonly<Record<string, DeviceLook>>;
  readonly dualCamera: DualCameraView;
  /** Puts a panel in the combined camera and opens that tool. */
  readonly onCombine: (source: string) => void;
  readonly audioDefaults: AppSettings["audio"];
  readonly game: { readonly panelId: string; readonly controls: ScreenGameProps } | undefined;
  readonly many: CanvasMany | undefined;
  /** Shown once there are several phones to use together. */
  readonly canOpenMany: boolean;
  readonly onOpenGames: (panelId: string) => void;
  readonly onToggleMany: () => void;
  readonly onOpenAudio: (deviceKey?: string) => void;
  readonly onOpenWorkspace: (deviceKey: string) => void;
  readonly onOpenConnect: () => void;
  /** False while the canvas is hidden behind another page; keyboard shortcuts must not run. */
  readonly active?: boolean;
}

interface DragState {
  readonly kind: "move" | "resize";
  readonly panelId: string;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly origin: CellRect;
  readonly edge?: ResizeEdge;
}

interface DragPreview {
  readonly kind: "move" | "resize";
  readonly panelId: string;
  readonly rect: CellRect;
}

const DEFAULT_GAP = 16;
const NO_DEVICES = [] as const;

function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roomTitle(roomId: string): string {
  const trimmed = roomId.trim();
  if (trimmed === "") return "this room";
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`;
}

function arrowDirection(key: string): CanvasDirection | undefined {
  switch (key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    default:
      return undefined;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** The main canvas for one room: a grid of live panels, drag to move, resize, select and zoom out. */
export function Canvas({
  roomId,
  agents,
  looks,
  dualCamera,
  audioDefaults,
  game,
  many,
  canOpenMany,
  onOpenGames,
  onCombine,
  onToggleMany,
  onOpenAudio,
  onOpenWorkspace,
  onOpenConnect,
  active = true,
}: CanvasProps) {
  const room = useCanvasRoom(roomId);
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : NO_DEVICES;
  const startDualCameraAction = dualCamera.start;
  const stopDualCameraAction = dualCamera.stop;
  const control = useControl();
  const audio = useAudioRouting();
  const agentPoints = useAgentPoints();
  const pins = useDevicePins();

  const gridRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(room.layout);
  const devicesRef = useRef(devices);
  const controlRef = useRef(control);
  const roomRef = useRef(room);
  const removePanelRef = useRef(room.removePanel);
  const movePanelRef = useRef(room.movePanel);
  const setPanelRectRef = useRef(room.setPanelRect);
  const selectRef = useRef(room.select);

  useEffect(() => {
    layoutRef.current = room.layout;
    devicesRef.current = devices;
    controlRef.current = control;
    roomRef.current = room;
    removePanelRef.current = room.removePanel;
    movePanelRef.current = room.movePanel;
    setPanelRectRef.current = room.setPanelRect;
    selectRef.current = room.select;
  });

  const [dragPreview, setDragPreview] = useState<DragPreview>();
  const dragRef = useRef<DragState | undefined>(undefined);
  const previewRef = useRef<DragPreview | undefined>(undefined);
  const previousRects = useRef(new Map<string, DOMRect>());
  const [cameraProblem, setCameraProblem] = useState<{
    readonly serial: string;
    readonly facing: CameraFacing;
    readonly text: string;
  }>();
  const [gridOpen, setGridOpen] = useState(false);
  const gridButtonRef = useRef<HTMLButtonElement>(null);
  const gridPopoverRef = useRef<HTMLDivElement>(null);
  const chipWrapRef = useRef<HTMLDivElement>(null);
  const [bottomReserve, setBottomReserve] = useState(0);
  const showMany = canOpenMany || many !== undefined;

  // Tell the room the grid's pixel area so auto layout can pick the shape that shows the most picture.
  const setArea = room.setArea;
  useEffect(() => {
    const element = gridRef.current;
    if (element === null) return;
    const measure = (): void => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const style = getComputedStyle(element);
      const gap = Number.parseFloat(style.columnGap);
      setArea({ width: bounds.width, height: bounds.height }, Number.isFinite(gap) ? gap : DEFAULT_GAP);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [setArea]);

  // Keep panels above the grid buttons when a panel reaches the corner under them. Only the saved
  // layout counts, so nothing moves while a panel is dragged or resized.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const chips = chipWrapRef.current;
    if (grid === null || chips === null) return;
    const measure = (): void => {
      const gridBounds = grid.getBoundingClientRect();
      const chipBounds = chips.getBoundingClientRect();
      if (gridBounds.width <= 0 || gridBounds.height <= 0) return;
      const style = getComputedStyle(grid);
      const parsedGapX = Number.parseFloat(style.columnGap);
      const parsedGapY = Number.parseFloat(style.rowGap);
      const gapX = Number.isFinite(parsedGapX) ? parsedGapX : DEFAULT_GAP;
      const gapY = Number.isFinite(parsedGapY) ? parsedGapY : DEFAULT_GAP;
      const reserve = gridBottomReserve(
        room.layout.panels,
        room.layout.grid,
        { width: gridBounds.width, height: gridBounds.height },
        gapX,
        gapY,
        {
          left: chipBounds.left - gridBounds.left,
          top: chipBounds.top - gridBounds.top,
          right: chipBounds.right - gridBounds.left,
          bottom: chipBounds.bottom - gridBounds.top,
        },
      );
      setBottomReserve((current) => (current === reserve ? current : reserve));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(chips);
    return () => observer.disconnect();
  }, [room.layout.panels, room.layout.grid, showMany]);

  // Move and resize panels calmly from where they were to where auto layout put them.
  useLayoutEffect(() => {
    const container = gridRef.current;
    const next = new Map<string, DOMRect>();
    if (container !== null) {
      const reduced =
        document.documentElement.dataset.motion === "reduced" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const element of container.querySelectorAll<HTMLElement>(".canvas-panel")) {
        const id = element.dataset["panelId"];
        if (id === undefined) continue;
        const now = element.getBoundingClientRect();
        next.set(id, now);
        const before = previousRects.current.get(id);
        if (reduced || before === undefined) continue;
        const dx = before.left - now.left;
        const dy = before.top - now.top;
        const sx = before.width / Math.max(1, now.width);
        const sy = before.height / Math.max(1, now.height);
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) continue;
        element.animate(
          [
            { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: "top left" },
            { transform: "none", transformOrigin: "top left" },
          ],
          { duration: 280, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
        );
      }
    }
    previousRects.current = next;
  }, [room.layout, bottomReserve]);

  const deviceByKey = useMemo(() => new Map(devices.map((device) => [device.serial, device] as const)), [devices]);

  const doctorTargets = useMemo<readonly DoctorTarget[]>(() => {
    const targets = new Map<string, DoctorTarget>();
    for (const device of devices) {
      if (!isReady(device)) continue;
      const target: DoctorTarget = { kind: "android", id: device.serial };
      targets.set(doctorTargetKey(target), target);
    }
    for (const panel of room.panels) {
      const target = surfaceFor(panel.screen)?.doctorTarget?.(panel.screen, deviceByKey.get(panel.screen.deviceKey));
      if (target !== undefined) targets.set(doctorTargetKey(target), target);
    }
    return [...targets.values()];
  }, [devices, room.panels, deviceByKey]);
  const doctorWarnings = useDoctorWarnings(doctorTargets, active);

  // Close the grid popover on an outside click or Escape.
  useEffect(() => {
    if (!gridOpen || !active) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (gridPopoverRef.current?.contains(target) === true) return;
      if (gridButtonRef.current?.contains(target) === true) return;
      setGridOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setGridOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [gridOpen, active]);

  // Arrow keys move the selection between panels unless focus is in a field or the phone.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (dragRef.current !== undefined) return;
      if (isTypingTarget(event.target)) return;
      const direction = arrowDirection(event.key);
      if (direction === undefined) return;
      const layout = layoutRef.current;
      const next = nextPanelSelection(layout, direction);
      if (next === undefined || next === layout.selectedId) return;
      event.preventDefault();
      selectRef.current(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  const beginDrag = useCallback(
    (kind: "move" | "resize", panelId: string, event: ReactPointerEvent<HTMLElement>, edge?: ResizeEdge) => {
      const panel = layoutRef.current.panels.find((item) => item.id === panelId);
      if (panel === undefined) return;
      event.preventDefault();
      try {
        gridRef.current?.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best effort; the window listeners still track the drag.
      }
      dragRef.current = {
        kind,
        panelId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        origin: panel.rect,
        ...(edge === undefined ? {} : { edge }),
      };
      const preview: DragPreview = { kind, panelId, rect: panel.rect };
      previewRef.current = preview;
      setDragPreview(preview);
    },
    [],
  );
  const onMoveStart = useCallback(
    (panelId: string, event: ReactPointerEvent<HTMLElement>) => beginDrag("move", panelId, event),
    [beginDrag],
  );
  const onResizeStart = useCallback(
    (panelId: string, event: ReactPointerEvent<HTMLElement>, edge: ResizeEdge) =>
      beginDrag("resize", panelId, event, edge),
    [beginDrag],
  );

  const draggingActive = dragPreview !== undefined;

  useEffect(() => {
    if (!draggingActive || !active) return;
    const onPointerMove = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (drag === undefined || event.pointerId !== drag.pointerId) return;
      const gridElement = gridRef.current;
      if (gridElement === null) return;
      const bounds = gridElement.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const grid = layoutRef.current.grid;
      const style = getComputedStyle(gridElement);
      const parsedGapX = Number.parseFloat(style.columnGap);
      const parsedGapY = Number.parseFloat(style.rowGap);
      const gapX = Number.isFinite(parsedGapX) ? parsedGapX : DEFAULT_GAP;
      const gapY = Number.isFinite(parsedGapY) ? parsedGapY : DEFAULT_GAP;
      const parsedBottom = Number.parseFloat(style.paddingBottom);
      const bottomInset = Number.isFinite(parsedBottom) ? parsedBottom : 0;
      const gridArea = { width: bounds.width, height: Math.max(0, bounds.height - bottomInset) };
      const stepX = (gridArea.width + gapX) / grid.cols;
      const stepY = (gridArea.height + gapY) / grid.rows;
      if (stepX <= 0 || stepY <= 0) return;
      const dx = (event.clientX - drag.startX) / stepX;
      const dy = (event.clientY - drag.startY) / stepY;
      let rect: CellRect;
      if (drag.kind === "move") {
        const x = clampValue(drag.origin.x + Math.round(dx), 0, grid.cols - drag.origin.w);
        const y = clampValue(drag.origin.y + Math.round(dy), 0, grid.rows - drag.origin.h);
        const next = movePanelInLayout(layoutRef.current, drag.panelId, x, y);
        rect = next.panels.find((panel) => panel.id === drag.panelId)?.rect ?? drag.origin;
      } else {
        const current = layoutRef.current;
        const resizing = current.panels.find((item) => item.id === drag.panelId);
        const surface = resizing === undefined ? undefined : surfaceFor(resizing.screen);
        const aspect = resizing === undefined ? undefined : surface?.contentAspect?.(resizing.screen);
        if (resizing !== undefined && surface !== undefined && aspect !== undefined) {
          const cells = gridCellSize(gridArea, grid, gapX, gapY);
          const others = current.panels.filter((item) => item.id !== drag.panelId).map((item) => item.rect);
          rect = aspectResizeRect(drag.origin, drag.edge ?? "se", Math.round(dx), Math.round(dy), grid, others, {
            ...cells,
            gapX,
            gapY,
            chromeHeight: surface.chromeHeight?.(resizing.screen) ?? 42,
            aspect,
          });
        } else {
          const wanted = resizeRectByEdge(drag.origin, drag.edge ?? "se", Math.round(dx), Math.round(dy), grid);
          const updated = setPanelRectInLayout(layoutRef.current, drag.panelId, wanted);
          rect = updated.panels.find((item) => item.id === drag.panelId)?.rect ?? drag.origin;
        }
      }
      const preview: DragPreview = { kind: drag.kind, panelId: drag.panelId, rect };
      previewRef.current = preview;
      setDragPreview(preview);
    };
    const finish = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (drag === undefined || event.pointerId !== drag.pointerId) return;
      const preview = previewRef.current;
      dragRef.current = undefined;
      previewRef.current = undefined;
      setDragPreview(undefined);
      if (preview === undefined) return;
      if (drag.kind === "move") movePanelRef.current(drag.panelId, preview.rect.x, preview.rect.y);
      else setPanelRectRef.current(drag.panelId, preview.rect);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [draggingActive, active]);

  const startCamera = useCallback(async (serial: string, facing: CameraFacing): Promise<boolean> => {
    setCameraProblem(undefined);
    try {
      const outcome = await window.ghosthands.startCamera(
        cameraSettingsFor(serial, facing, loadCameraPrefs(browserStorage()), audioDefaults),
      );
      if (outcome.ok) return true;
      setCameraProblem({ serial, facing, text: outcome.error });
    } catch (error) {
      setCameraProblem({ serial, facing, text: error instanceof Error ? error.message : String(error) });
    }
    return false;
  }, [audioDefaults]);
  const stopCamera = useCallback((serial: string) => {
    void window.ghosthands.stopCamera(serial).catch(() => undefined);
  }, []);
  const startDualCamera = useCallback(
    (serial: string) => {
      void startDualCameraAction(serial);
    },
    [startDualCameraAction],
  );
  const stopDualCamera = useCallback((serial: string) => {
    void stopDualCameraAction(serial).catch(() => undefined);
  }, [stopDualCameraAction]);
  const unlock = useCallback((serial: string) => {
    void window.ghosthands.unlockDevice(serial).catch(() => undefined);
  }, []);

  const switchSource = useCallback(
    (panelId: string, target: PanelSourceTarget) => {
      const layout = layoutRef.current;
      const panel = layout.panels.find((item) => item.id === panelId);
      if (panel === undefined) return;
      const deviceKey = panel.screen.deviceKey;
      const device = devicesRef.current.find((item) => item.serial === deviceKey);
      const name = device === undefined ? panel.screen.title : displayName(device);
      if (target === "screen") {
        if (displayForScreenRef(panel.screen) !== undefined) return;
        roomRef.current.setPanelScreen(panelId, displayScreenRef(deviceKey, MAIN_DISPLAY, name));
        stopCamera(deviceKey);
        return;
      }
      const facing: CameraFacing = target === "front" ? "front" : "back";
      if (isDualCameraScreenRef(panel.screen)) {
        const otherDualPanel = layout.panels.some(
          (item) => item.id !== panelId && item.screen.deviceKey === deviceKey && isDualCameraScreenRef(item.screen),
        );
        if (!otherDualPanel) stopDualCamera(deviceKey);
      }
      if (facingForScreenRef(panel.screen) !== facing || isDualCameraScreenRef(panel.screen)) {
        roomRef.current.setPanelScreen(panelId, cameraScreenRef(deviceKey, facing, name));
      }
      void startCamera(deviceKey, facing);
    },
    [startCamera, stopCamera, stopDualCamera],
  );

  const onUserInput = useCallback((serial: string) => {
    controlRef.current.noteUserInput(serial);
  }, []);

  const closePanel = (panelId: string): void => {
    const panel = layoutRef.current.panels.find((item) => item.id === panelId);
    if (panel === undefined) return;
    const display = displayForScreenRef(panel.screen);
    if (isDualCameraScreenRef(panel.screen)) {
      const anotherDualPanel = layoutRef.current.panels.some(
        (item) => item.id !== panelId && item.screen.deviceKey === panel.screen.deviceKey && isDualCameraScreenRef(item.screen),
      );
      if (!anotherDualPanel) stopDualCamera(panel.screen.deviceKey);
    }
    const open = agents.rooms.find(
      (item) => item.serial === panel.screen.deviceKey && item.display === display && !item.fallback,
    );
    if (open !== undefined) void window.ghosthands.closeRoom(open.id);
    removePanelRef.current(panelId);
  };

  // Permission requests go next to the agent cursor when its position on the panel is known.
  const pendingByPanel = new Map<string, PanelPrompt[]>();
  const fallbackPrompts: PermissionPrompt[] = [];
  for (const prompt of agents.prompts) {
    if (prompt.serial === "pc") {
      fallbackPrompts.push(prompt);
      continue;
    }
    const screenPanels = room.panels.filter(
      (panel) => panel.screen.deviceKey === prompt.serial && displayForScreenRef(panel.screen) !== undefined,
    );
    const target =
      screenPanels.find((panel) => panel.id === room.selectedId) ??
      screenPanels.find((panel) => displayForScreenRef(panel.screen) === MAIN_DISPLAY) ??
      screenPanels[0];
    if (target === undefined) {
      fallbackPrompts.push(prompt);
      continue;
    }
    const display = displayForScreenRef(target.screen) ?? MAIN_DISPLAY;
    const point = agentPoints.get(agentPointKey(prompt.agentName, prompt.serial, display));
    if (point === undefined) {
      fallbackPrompts.push(prompt);
      continue;
    }
    const list = pendingByPanel.get(target.id);
    if (list === undefined) pendingByPanel.set(target.id, [{ prompt, point }]);
    else list.push({ prompt, point });
  }
  const fallbackPrompt = fallbackPrompts[0];

  const panelCount = room.panels.length;
  const isDragging = dragPreview !== undefined;

  return (
    <div className={isDragging ? "canvas-shell is-dragging" : "canvas-shell"} aria-label={`${roomTitle(roomId)} canvas`}>
      <div
        ref={gridRef}
        className={panelCount === 0 ? "canvas-grid is-empty" : "canvas-grid"}
        style={{
          gridTemplateColumns: `repeat(${room.grid.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${room.grid.rows}, minmax(0, 1fr))`,
          ...(bottomReserve > 0 ? { paddingBottom: bottomReserve } : {}),
        }}
      >
        {isDragging &&
          Array.from({ length: room.grid.rows }, (_rowIndex, rowIndex) =>
            Array.from({ length: room.grid.cols }, (_columnIndex, columnIndex) => (
              <div
                key={`cell-${columnIndex}-${rowIndex}`}
                className="canvas-cell"
                style={{ gridColumn: `${columnIndex + 1}`, gridRow: `${rowIndex + 1}` }}
                aria-hidden="true"
              />
            )),
          )}
        {panelCount === 0 && (
          <div className="canvas-empty">
            <span className="canvas-empty-icon" aria-hidden="true">
              <MonitorIcon size={22} />
            </span>
            <h2 className="canvas-empty-title">No panels yet</h2>
            <p className="small muted">
              {devices.length === 0
                ? "Connect a device to add its screen here."
                : "Click a device on the left and pick a screen."}
            </p>
            {devices.length === 0 && (
              <button type="button" className="btn primary" onClick={onOpenConnect}>
                Connect a device
              </button>
            )}
          </div>
        )}

        {room.panels.map((panel) => {
          const screen = panel.screen;
          const device = deviceByKey.get(screen.deviceKey);
          const deviceName =
            looks[screen.deviceKey]?.nickname ?? (device === undefined ? screen.title : displayName(device));
          const foundSurface = surfaceFor(screen);
          const surface = foundSurface ?? missingSurface;
          const target = foundSurface?.doctorTarget?.(screen, device);
          const warnings = target === undefined ? 0 : (doctorWarnings[doctorTargetKey(target)] ?? 0);
          const services: SurfaceServices = {
            panel,
            selected: room.selectedId === panel.id,
            dragging: dragPreview?.panelId === panel.id,
            style: {
              gridColumn: `${panel.rect.x + 1} / span ${panel.rect.w}`,
              gridRow: `${panel.rect.y + 1} / span ${panel.rect.h}`,
            },
            device,
            deviceName,
            look: looks[screen.deviceKey],
            doctorWarnings: warnings,
            dualCamera,
            audio,
            audioDefaults,
            cameraProblem:
              cameraProblem?.serial === screen.deviceKey && cameraProblem.facing === facingForScreenRef(screen)
                ? cameraProblem.text
                : undefined,
            game: game?.panelId === panel.id ? game.controls : undefined,
            many:
              many === undefined || displayForScreenRef(screen) === undefined
                ? undefined
                : {
                    picked: many.picked.has(screen.id),
                    onToggle: () => many.onToggle(screen.id),
                    onBroadcast: many.picked.has(screen.id) ? many.onBroadcast : undefined,
                  },
            inlinePrompts: pendingByPanel.get(panel.id) ?? [],
            onClose: () => closePanel(panel.id),
            onOpenGames,
            onCombine,
            control,
            onAnswerPrompt: (id, answer) => agents.answer(id, answer),
            onSwitchSource: switchSource,
            onStartCamera: startCamera,
            onStopCamera: stopCamera,
            onStartDualCamera: startDualCamera,
            onStopDualCamera: stopDualCamera,
            onUnlock: pins.serials.includes(screen.deviceKey) ? unlock : undefined,
            onOpenAudio: (deviceKey) => onOpenAudio(deviceKey),
            onOpenWorkspace,
            onUserInput,
            onSelect: (panelId) => selectRef.current(panelId),
            onMoveStart,
            onResizeStart,
          };
          const key = `${panel.id}:${surface.kinds.join(",") || "missing"}`;
          return (
            <SurfaceServicesProvider key={key} value={services}>
              <PanelFrame surface={surface} />
            </SurfaceServicesProvider>
          );
        })}

        {dragPreview !== undefined && (
          <div
            className="canvas-drag-ghost"
            style={{
              gridColumn: `${dragPreview.rect.x + 1} / span ${dragPreview.rect.w}`,
              gridRow: `${dragPreview.rect.y + 1} / span ${dragPreview.rect.h}`,
            }}
            aria-hidden="true"
          />
        )}
      </div>

      <div ref={chipWrapRef} className="canvas-grid-chip-wrap">
        {(canOpenMany || many !== undefined) && (
          <button
            type="button"
            className="canvas-grid-chip"
            data-usage="grid-open"
            aria-pressed={many !== undefined}
            onClick={onToggleMany}
          >
            <Icon name="layers" size="sm" />
            <span>Many phones</span>
          </button>
        )}
        <button
          ref={gridButtonRef}
          type="button"
          className="canvas-grid-chip"
          aria-haspopup="dialog"
          aria-expanded={gridOpen}
          onClick={() => setGridOpen((open) => !open)}
        >
          <GridIcon size={14} />
          <span>
            Grid {room.grid.cols} x {room.grid.rows}
          </span>
          <Icon name="chevron" size="xs" />
        </button>
        {gridOpen && (
          <div ref={gridPopoverRef} className="canvas-grid-popover" role="dialog" aria-label="Grid size">
            <span className="label">Grid size</span>
            <div className="grid-size-row">
              <span>Columns</span>
              <div className="grid-step-group" role="group" aria-label="Columns">
                <button
                  type="button"
                  className="grid-step"
                  aria-label="Fewer columns"
                  disabled={room.grid.cols <= MIN_GRID}
                  title={room.grid.cols <= MIN_GRID ? "Already at one column." : undefined}
                  onClick={() => room.setGridSize(room.grid.cols - 1, room.grid.rows)}
                >
                  -
                </button>
                <span className="grid-value" aria-live="polite">
                  {room.grid.cols}
                </span>
                <button
                  type="button"
                  className="grid-step"
                  aria-label="More columns"
                  disabled={room.grid.cols >= MAX_GRID}
                  title={room.grid.cols >= MAX_GRID ? "Already at the largest grid." : undefined}
                  onClick={() => room.setGridSize(room.grid.cols + 1, room.grid.rows)}
                >
                  +
                </button>
              </div>
            </div>
            <div className="grid-size-row">
              <span>Rows</span>
              <div className="grid-step-group" role="group" aria-label="Rows">
                <button
                  type="button"
                  className="grid-step"
                  aria-label="Fewer rows"
                  disabled={room.grid.rows <= MIN_GRID}
                  title={room.grid.rows <= MIN_GRID ? "Already at one row." : undefined}
                  onClick={() => room.setGridSize(room.grid.cols, room.grid.rows - 1)}
                >
                  -
                </button>
                <span className="grid-value" aria-live="polite">
                  {room.grid.rows}
                </span>
                <button
                  type="button"
                  className="grid-step"
                  aria-label="More rows"
                  disabled={room.grid.rows >= MAX_GRID}
                  title={room.grid.rows >= MAX_GRID ? "Already at the largest grid." : undefined}
                  onClick={() => room.setGridSize(room.grid.cols, room.grid.rows + 1)}
                >
                  +
                </button>
              </div>
            </div>
            <p className="grid-note">Panels snap to cells. Saved for {roomTitle(roomId)}.</p>
          </div>
        )}
      </div>

      {active && fallbackPrompt !== undefined && (
        <PermissionDialog
          prompt={fallbackPrompt}
          onAnswer={(answer) => agents.answer(fallbackPrompt.id, answer)}
        />
      )}
    </div>
  );
}
