import { useSyncExternalStore } from "react";
import { EMPTY_ROUTING_STATE, parseRoutingState, type RoutingState } from "./routing.js";

/** Saved routing links, virtual targets and mutes, shared by the routing view and panel buttons. */

const STORAGE_KEY = "ghosthands.audio.routing.v1";

let current: RoutingState | undefined;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function load(): RoutingState {
  const store = storage();
  if (store === undefined) return EMPTY_ROUTING_STATE;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (raw === null || raw.trim() === "") return EMPTY_ROUTING_STATE;
    const parsed: unknown = JSON.parse(raw);
    return parseRoutingState(parsed);
  } catch {
    return EMPTY_ROUTING_STATE;
  }
}

function persist(state: RoutingState): void {
  const store = storage();
  if (store === undefined) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep the state in memory when storage is unavailable.
  }
}

export function getRoutingState(): RoutingState {
  if (current === undefined) current = load();
  return current;
}

export function setRoutingState(next: RoutingState): RoutingState {
  current = next;
  persist(next);
  for (const listener of listeners) listener();
  return next;
}

export function updateRoutingState(updater: (state: RoutingState) => RoutingState): RoutingState {
  return setRoutingState(updater(getRoutingState()));
}

export function subscribeRoutingState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRoutingState(): RoutingState {
  return useSyncExternalStore(subscribeRoutingState, getRoutingState, getRoutingState);
}
