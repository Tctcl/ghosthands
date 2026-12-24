import { useEffect, useMemo, useState } from "react";
import type { AgentListening } from "../../../shared/agents.js";
import type { CameraModeState } from "../../../shared/camera.js";

export interface AgentUse {
  readonly agentName: string;
  readonly serial: string;
  /** "microphone", "front camera", … */
  readonly what: string;
  /** False while an agent only listens in on a session the user started. */
  readonly canStop: boolean;
}

function usesOf(state: CameraModeState): string {
  const sound = state.mic ? "microphone" : state.phoneSpeaker ? "phone sound" : undefined;
  if (state.audioOnly === true) return sound ?? "phone sound";
  const camera = `${state.cameraFacing ?? "back"} camera`;
  return sound === undefined ? camera : `${camera} and ${sound}`;
}

/** What agents film or hear right now, from cameras they started and sessions they listen to. */
export function agentUses(cameras: readonly CameraModeState[], listening: readonly AgentListening[]): AgentUse[] {
  const started = cameras.flatMap((state): AgentUse[] =>
    state.running && state.serial !== undefined && state.startedBy !== undefined
      ? [{ agentName: state.startedBy, serial: state.serial, what: usesOf(state), canStop: true }]
      : [],
  );
  const extra = listening
    .filter((use) => !started.some((item) => item.serial === use.serial && item.agentName === use.agentName))
    .map((use): AgentUse => ({
      agentName: use.agentName,
      serial: use.serial,
      what: use.source === "mic" ? "microphone" : "phone sound",
      canStop: false,
    }));
  return [...started, ...extra];
}

export function useAgentUses(listening: readonly AgentListening[] | undefined): readonly AgentUse[] {
  const [cameras, setCameras] = useState<ReadonlyMap<string, CameraModeState>>(new Map());
  useEffect(() => {
    let cancelled = false;
    const keep = (serial: string, state: CameraModeState): void => {
      if (!cancelled) setCameras((current) => new Map(current).set(serial, state));
    };
    void window.ghosthands.cameraState().then(
      (state) => {
        if (state.serial !== undefined) keep(state.serial, state);
      },
      () => undefined,
    );
    const stop = window.ghosthands.onCameraEvent((event) => {
      if (event.kind === "state") keep(event.serial, event.state);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
  return useMemo(() => agentUses([...cameras.values()], listening ?? []), [cameras, listening]);
}
