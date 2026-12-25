import { useEffect, useState } from "react";
import type { ActivityEntry, AgentsState, PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { captureAreas, captureJpeg, captureSignature } from "./capture";

const MAX_ACTIVITY = 50;

export interface AgentsView {
  readonly state: AgentsState | undefined;
  readonly activity: readonly ActivityEntry[];
  readonly prompts: readonly PermissionPrompt[];
  readonly rooms: readonly Room[];
  readonly answer: (id: string, answer: PermissionAnswer) => void;
}

/**
 * Agents as the window sees them. Also does jobs for the main process: opens a screen
 * (or room) when an agent needs it, and returns screenshots from the screens it shows.
 */
export function useAgents(
  openScreen: (serial: string, display?: string, room?: Room) => void,
  closeScreen: (serial: string, display: string) => void,
  onAction: (serial: string, display: string) => void,
): AgentsView {
  const [state, setState] = useState<AgentsState>();
  const [activity, setActivity] = useState<readonly ActivityEntry[]>([]);
  const [prompts, setPrompts] = useState<readonly PermissionPrompt[]>([]);
  const [rooms, setRooms] = useState<readonly Room[]>([]);

  useEffect(() => {
    void window.ghosthands.agentsState().then((next) => {
      setState(next);
      setRooms(next.rooms);
    });
    return window.ghosthands.onAgentsEvent((event) => {
      switch (event.kind) {
        case "state":
          setState(event.state);
          setRooms(event.state.rooms);
          break;
        case "rooms":
          setRooms(event.rooms);
          break;
        case "activity":
          setActivity((list) => [event.entry, ...list].slice(0, MAX_ACTIVITY));
          break;
        case "permission":
          // The phone's screen opens once the agent is allowed to use it, not when it asks.
          setPrompts((list) => [...list, event.prompt]);
          break;
        case "permissionDone":
          setPrompts((list) => list.filter((prompt) => prompt.id !== event.id));
          break;
        case "openScreen":
          openScreen(event.serial, event.display, event.room);
          break;
        case "closeScreen":
          closeScreen(event.serial, event.display);
          break;
        case "capture":
          captureJpeg(event.serial, event.width, event.height, event.display, undefined, event.area === undefined ? event.id : undefined, event.area).then(
            (data) => window.ghosthands.sendCapture({ id: event.id, ok: true, data }),
            (error: unknown) =>
              window.ghosthands.sendCapture({
                id: event.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              }),
          );
          break;
        case "look":
          captureAreas(event.serial, event.areas, event.display, event.still).then(
            (data) => window.ghosthands.sendCapture({ id: event.id, ok: true, data }),
            (error: unknown) =>
              window.ghosthands.sendCapture({
                id: event.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              }),
          );
          break;
        case "signature":
          captureSignature(event.serial, event.display).then(
            (data) => window.ghosthands.sendSignature({ id: event.id, ok: true, data }),
            (error: unknown) =>
              window.ghosthands.sendSignature({
                id: event.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              }),
          );
          break;
        case "action":
          onAction(event.action.serial, event.action.display ?? MAIN_DISPLAY);
          break;
      }
    });
  }, [openScreen, closeScreen, onAction]);

  const answer = (id: string, reply: PermissionAnswer) => {
    window.ghosthands.answerPermission(id, reply);
    setPrompts((list) => list.filter((p) => p.id !== id));
  };

  return { state, activity, prompts, rooms, answer };
}
