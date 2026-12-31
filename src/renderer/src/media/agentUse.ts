import { useEffect, useMemo, useState } from "react";
import type { AgentListening } from "../../../shared/agents.js";
import type { CameraFacing, CameraModeState } from "../../../shared/camera.js";

export interface AgentUse {
  readonly agentName: string;
  readonly serial: string;
  /** "microphone", "front camera", … */
  readonly what: string;
  /** False while an agent only listens in on a session the user started. */
  readonly canStop: boolean;
  /** The side the agent films with. Missing while it only listens. */
  readonly camera?: CameraFacing | undefined;
}

export type CameraPanelStep =
  | { readonly kind: "add"; readonly serial: string; readonly facing: CameraFacing }
  | { readonly kind: "turn"; readonly panelId: string; readonly serial: string; readonly facing: CameraFacing };

/**
 * The panels to open so the user sees every camera an agent films with. `before` holds what was running already, so a
 * panel the user closed stays closed. A camera that changes sides keeps its panel.
 */
export function cameraPanelSteps(
  uses: readonly AgentUse[],
  before: ReadonlyMap<string, CameraFacing>,
  panels: readonly { readonly id: string; readonly screen: { readonly deviceKey: string; readonly kind: string } }[],
): CameraPanelStep[] {
  const steps: CameraPanelStep[] = [];
  for (const { serial, camera: facing } of uses) {
    if (facing === undefined || before.get(serial) === facing) continue;
    const own = panels.filter((panel) => panel.screen.deviceKey === serial);
    if (own.some((panel) => panel.screen.kind === `${facing}-cam`)) continue;
    const other = own.find((panel) => panel.screen.kind === (facing === "front" ? "back-cam" : "front-cam"));
    if (other !== undefined) steps.push({ kind: "turn", panelId: other.id, serial, facing });
    else if (!before.has(serial)) steps.push({ kind: "add", serial, facing });
  }
  return steps;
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
      ? [
          {
            agentName: state.startedBy,
            serial: state.serial,
            what: usesOf(state),
            canStop: true,
            ...(state.audioOnly === true ? {} : { camera: state.cameraFacing ?? "back" }),
          },
        ]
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
