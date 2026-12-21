import { useEffect, useState } from "react";
import type { ActivityEntry, AgentsState, PermissionPrompt } from "../../shared/agents.js";
import { captureJpeg } from "./capture";

const MAX_ACTIVITY = 50;

export interface AgentsView {
  readonly state: AgentsState | undefined;
  readonly activity: readonly ActivityEntry[];
  readonly prompts: readonly PermissionPrompt[];
  readonly answer: (id: string, allow: boolean) => void;
}

/**
 * Agents as the window sees them. Also does two jobs for the main process: opens a device's
 * screen when an agent needs it, and returns screenshots from the screens it shows.
 */
export function useAgents(openScreen: (serial: string) => void, onAction: (serial: string) => void): AgentsView {
  const [state, setState] = useState<AgentsState>();
  const [activity, setActivity] = useState<readonly ActivityEntry[]>([]);
  const [prompts, setPrompts] = useState<readonly PermissionPrompt[]>([]);

  useEffect(() => {
    void window.ghosthands.agentsState().then(setState);
    return window.ghosthands.onAgentsEvent((event) => {
      switch (event.kind) {
        case "state":
          setState(event.state);
          break;
        case "activity":
          setActivity((list) => [event.entry, ...list].slice(0, MAX_ACTIVITY));
          break;
        case "permission":
          setPrompts((list) => [...list, event.prompt]);
          openScreen(event.prompt.serial);
          break;
        case "openScreen":
          openScreen(event.serial);
          break;
        case "capture":
          captureJpeg(event.serial, event.width, event.height).then(
            (data) => window.ghosthands.sendCapture({ id: event.id, ok: true, data }),
            (error: unknown) =>
              window.ghosthands.sendCapture({
                id: event.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              }),
          );
          break;
        case "action":
          onAction(event.action.serial);
          break;
      }
    });
  }, [openScreen, onAction]);

  const answer = (id: string, allow: boolean) => {
    window.ghosthands.answerPermission(id, allow);
    setPrompts((list) => list.filter((p) => p.id !== id));
  };

  return { state, activity, prompts, answer };
}
