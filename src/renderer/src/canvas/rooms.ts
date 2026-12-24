import type { CanvasStorage } from "./layout";

/** The named rooms in the top bar. Each keeps its own panel layout. */

export const DEFAULT_ROOMS: readonly string[] = ["Studio"];
export const MAX_ROOMS = 20;
export const MAX_ROOM_NAME = 24;
const ROOMS_KEY = "ghosthands.room-names";

/** Why this name can't be a new room, or undefined when it can. */
export function roomNameProblem(rooms: readonly string[], name: string): string | undefined {
  const wanted = name.trim();
  if (wanted === "") return "Give the room a name.";
  if (wanted.length > MAX_ROOM_NAME) return `Keep the name to ${MAX_ROOM_NAME} characters.`;
  if (rooms.some((room) => room.toLowerCase() === wanted.toLowerCase())) return "There is already a room with this name.";
  if (rooms.length >= MAX_ROOMS) return `Keep to ${MAX_ROOMS} rooms. Delete one first.`;
  return undefined;
}

export function loadRooms(storage: CanvasStorage | undefined): readonly string[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(ROOMS_KEY) ?? "null");
    if (!Array.isArray(raw)) return DEFAULT_ROOMS;
    const rooms: string[] = [];
    for (const name of raw) {
      if (typeof name === "string" && roomNameProblem(rooms, name) === undefined) rooms.push(name.trim());
    }
    return rooms.length === 0 ? DEFAULT_ROOMS : rooms;
  } catch {
    return DEFAULT_ROOMS;
  }
}

export function saveRooms(storage: CanvasStorage | undefined, rooms: readonly string[]): void {
  try {
    storage?.setItem(ROOMS_KEY, JSON.stringify(rooms));
  } catch {
    // Storage can be unavailable; the rooms still work for this window.
  }
}

