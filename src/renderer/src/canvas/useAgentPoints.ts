import { useEffect, useState } from "react";
import { MAIN_DISPLAY } from "../../../shared/screen.js";

export interface AgentPoint {
  readonly x: number;
  readonly y: number;
  readonly seq: number;
  readonly slot: number;
}

export type AgentPointsMap = ReadonlyMap<string, AgentPoint>;

export function agentPointKey(agentName: string, serial: string, display: string): string {
  return `${agentName}\u0000${serial}\u0000${display}`;
}

/** The latest cursor position each agent drew on each screen, in video pixels. */
export function useAgentPoints(): AgentPointsMap {
  const [points, setPoints] = useState<AgentPointsMap>(() => new Map());

  useEffect(() => {
    let seq = 0;
    return window.ghosthands.onAgentsEvent((event) => {
      if (event.kind !== "action") return;
      const action = event.action;
      const display = action.display ?? MAIN_DISPLAY;
      const key = agentPointKey(action.agentName, action.serial, display);
      seq += 1;
      setPoints((current) => {
        const last = action.points.at(-1);
        const previous = current.get(key);
        if (last === undefined && action.label === undefined) return current;
        const x = last?.x ?? previous?.x;
        const y = last?.y ?? previous?.y;
        if (x === undefined || y === undefined) return current;
        const next = new Map(current);
        next.set(key, { x, y, seq, slot: action.slot });
        return next;
      });
    });
  }, []);

  return points;
}
