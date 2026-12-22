import { useEffect, useState } from "react";
import type { PhoneMicState, PhoneSpeakerState } from "../../../shared/audio.js";
import type { CameraModeState } from "../../../shared/camera.js";

export interface AudioRoutingState {
  readonly phoneMic: PhoneMicState | undefined;
  readonly phoneSpeaker: PhoneSpeakerState | undefined;
}

export type PanelAudioState = "muted" | "live" | "linked";

/** Phone mic and speaker routing state from the existing audio IPC. */
export function useAudioRouting(): AudioRoutingState {
  const [state, setState] = useState<AudioRoutingState>({ phoneMic: undefined, phoneSpeaker: undefined });

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.audioStatus().then(
      (status) => {
        if (!cancelled) setState({ phoneMic: status.phoneMic, phoneSpeaker: status.phoneSpeaker });
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAudioState((event) => {
      setState({ phoneMic: event.phoneMic, phoneSpeaker: event.phoneSpeaker });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}

/** How many audio links this device currently has on the PC. */
export function panelAudioLinks(audio: AudioRoutingState, serial: string): number {
  let links = 0;
  if (audio.phoneMic?.running === true && audio.phoneMic.serial === serial) links += 1;
  if (audio.phoneSpeaker?.running === true && audio.phoneSpeaker.serial === serial) links += 1;
  return links;
}

/** The panel's audio state: routed to the PC (linked), live from camera audio, or off (muted). */
export function panelAudioState(
  audio: AudioRoutingState,
  camera: CameraModeState | undefined,
  serial: string,
): PanelAudioState {
  if (panelAudioLinks(audio, serial) > 0) return "linked";
  if (
    camera?.running === true &&
    camera.serial === serial &&
    (camera.mic || camera.phoneSpeaker || camera.audioOnly === true)
  ) {
    return "live";
  }
  return "muted";
}
