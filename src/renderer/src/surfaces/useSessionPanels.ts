import { useCallback, useEffect, useRef } from "react";
import type { CanvasPanel } from "../canvas/layout";
import { appScreenRef, browserScreenRef, isSessionScreenRef, type ScreenRef } from "../canvas/screens";
import type { CanvasRoomView } from "../canvas/useCanvasRoom";

/** The browsers and apps agents have open, as the panels that show them. */
export interface SessionPanelsState {
  /** Open session screens, keyed by the panel's screen id. */
  readonly open: ReadonlyMap<string, ScreenRef>;
  /** Session screens the user took away: they must not come back until the main process reports them closed. */
  readonly taken: ReadonlySet<string>;
  /** Session screens that had a panel in the active room when it was last seen. */
  readonly present: ReadonlySet<string>;
  /** Session screens whose panel was added and has not been seen in the room yet. */
  readonly pending: ReadonlySet<string>;
}

export function emptySessionPanels(): SessionPanelsState {
  return { open: new Map(), taken: new Set(), present: new Set(), pending: new Set() };
}

export type SessionPanelsChange =
  | { readonly kind: "upsert"; readonly screen: ScreenRef }
  | { readonly kind: "closed"; readonly screenId: string }
  | { readonly kind: "room" };

export type SessionPanelEffect =
  | { readonly kind: "add"; readonly screen: ScreenRef }
  | { readonly kind: "remove"; readonly panelId: string }
  | { readonly kind: "close"; readonly screen: ScreenRef };

export interface SessionPanelsInput {
  readonly state: SessionPanelsState;
  readonly change: SessionPanelsChange;
  /** The panels of the room that is open now. */
  readonly panels: readonly CanvasPanel[];
  /** True when the active room changed, so a missing panel there is normal and not the user taking it away. */
  readonly switched?: boolean;
}

export interface SessionPanelsUpdate {
  readonly state: SessionPanelsState;
  readonly effects: readonly SessionPanelEffect[];
}

/**
 * Keeps the open browsers and apps as panels in the active room. The logic is pure so the room switching and the
 * user closing a panel can be tested without a window.
 */
export function updateSessionPanels({ state, change, panels, switched = false }: SessionPanelsInput): SessionPanelsUpdate {
  const open = new Map(state.open);
  const taken = new Set(state.taken);
  let pending = new Set(state.pending);

  if (change.kind === "upsert") {
    open.set(change.screen.id, change.screen);
  } else if (change.kind === "closed") {
    open.delete(change.screenId);
    taken.delete(change.screenId);
    pending.delete(change.screenId);
  }
  if (switched) pending = new Set();

  const sessionPanels = panels.filter((panel) => isSessionScreenRef(panel.screen));
  const panelIds = new Set(sessionPanels.map((panel) => panel.screen.id));
  const effects: SessionPanelEffect[] = [];
  for (const id of panelIds) pending.delete(id);

  // A session that was in this room a moment ago and is open, but whose panel is gone, was taken away by the user.
  if (!switched) {
    for (const id of state.present) {
      const screen = open.get(id);
      if (screen === undefined || taken.has(id) || panelIds.has(id)) continue;
      taken.add(id);
      pending.delete(id);
      effects.push({ kind: "close", screen });
    }
  }

  for (const panel of sessionPanels) {
    const id = panel.screen.id;
    if (!open.has(id) || taken.has(id)) {
      effects.push({ kind: "remove", panelId: panel.id });
      pending.delete(id);
    }
  }

  for (const [id, screen] of open) {
    if (taken.has(id) || panelIds.has(id) || pending.has(id)) continue;
    pending.add(id);
    effects.push({ kind: "add", screen });
  }

  return { state: { open, taken, present: panelIds, pending }, effects };
}

function closedBrowserScreenId(id: string): string {
  return browserScreenRef({ id, name: "" }).id;
}

function closedAppScreenId(id: string): string {
  return appScreenRef({ id, name: "" }).id;
}

/** Keeps the open browsers and apps as panels in the room that is open now. */
export function useSessionPanels(room: CanvasRoomView): void {
  const roomRef = useRef(room);
  const stateRef = useRef<SessionPanelsState>(emptySessionPanels());
  const actionsRef = useRef(room.addPanel);

  const dispatch = useCallback((change: SessionPanelsChange, switched = false): void => {
    const current = roomRef.current;
    const result = updateSessionPanels({
      state: stateRef.current,
      change,
      panels: current.panels,
      ...(switched ? { switched: true } : {}),
    });
    stateRef.current = result.state;
    for (const effect of result.effects) {
      if (effect.kind === "add") current.addPanel(effect.screen);
      else if (effect.kind === "remove") current.removePanel(effect.panelId);
      else if (effect.screen.kind === "app") void window.ghosthands.appClose(effect.screen.deviceKey);
      else void window.ghosthands.browserClose(effect.screen.deviceKey);
    }
  }, []);

  // Switching rooms moves the panels that follow the open sessions into the new room.
  useEffect(() => {
    roomRef.current = room;
    const switched = actionsRef.current !== room.addPanel;
    actionsRef.current = room.addPanel;
    dispatch({ kind: "room" }, switched);
  }, [room, dispatch]);

  useEffect(() => {
    let active = true;
    const stopBrowsers = window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind === "open" || event.kind === "changed") {
        dispatch({ kind: "upsert", screen: browserScreenRef(event.browser) });
      } else if (event.kind === "closed") {
        dispatch({ kind: "closed", screenId: closedBrowserScreenId(event.id) });
      }
    });
    const stopApps = window.ghosthands.onAppsEvent((event) => {
      if (event.kind === "open" || event.kind === "changed") {
        dispatch({ kind: "upsert", screen: appScreenRef(event.app) });
      } else if (event.kind === "closed") {
        dispatch({ kind: "closed", screenId: closedAppScreenId(event.id) });
      }
    });
    void window.ghosthands.browsersList().then(
      (list) => {
        if (!active) return;
        for (const browser of list) dispatch({ kind: "upsert", screen: browserScreenRef(browser) });
      },
      () => undefined,
    );
    void window.ghosthands.appsList().then(
      (list) => {
        if (!active) return;
        for (const app of list) dispatch({ kind: "upsert", screen: appScreenRef(app) });
      },
      () => undefined,
    );
    return () => {
      active = false;
      stopBrowsers();
      stopApps();
    };
  }, [dispatch]);
}
