import type { AudioStateEvent } from "../../../shared/audio.js";
import { desiredAudioHelpers, type AudioDeviceGroup, type RoutingState } from "./routing.js";

export interface AudioSyncResult {
  readonly runtime: AudioStateEvent;
  readonly error?: string;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts or stops the existing Phone mic and Phone speaker helpers so they match
 * the active, unmuted links. Never changes a PC default device.
 */
export async function syncAudioHelpers(
  groups: readonly AudioDeviceGroup[],
  state: RoutingState,
  runtime: AudioStateEvent,
): Promise<AudioSyncResult> {
  const desired = desiredAudioHelpers(groups, state);
  const errors: string[] = [];
  let phoneMic = runtime.phoneMic;
  let phoneSpeaker = runtime.phoneSpeaker;

  if (desired.phoneMic === undefined) {
    if (phoneMic.running) {
      const result = await window.ghosthands
        .stopPhoneMic()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (result.ok) phoneMic = result.phoneMic;
      else errors.push(result.error);
    }
  } else if (!(phoneMic.running && phoneMic.serial === desired.phoneMic.serial)) {
    let canStart = true;
    if (phoneMic.running) {
      const stopped = await window.ghosthands
        .stopPhoneMic()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (stopped.ok) phoneMic = stopped.phoneMic;
      else {
        canStart = false;
        errors.push(stopped.error);
      }
    }
    if (canStart) {
      const started = await window.ghosthands
        .startPhoneMic(desired.phoneMic.serial)
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (started.ok) phoneMic = started.phoneMic;
      else errors.push(started.error);
    }
  }

  if (desired.phoneSpeaker === undefined) {
    if (phoneSpeaker.running) {
      const result = await window.ghosthands
        .stopPhoneSpeaker()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (result.ok) phoneSpeaker = result.phoneSpeaker;
      else errors.push(result.error);
    }
  } else if (!(phoneSpeaker.running && phoneSpeaker.serial === desired.phoneSpeaker.serial)) {
    let canStart = true;
    if (phoneSpeaker.running) {
      const stopped = await window.ghosthands
        .stopPhoneSpeaker()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (stopped.ok) phoneSpeaker = stopped.phoneSpeaker;
      else {
        canStart = false;
        errors.push(stopped.error);
      }
    }
    if (canStart) {
      const started = await window.ghosthands
        .startPhoneSpeaker(desired.phoneSpeaker.serial)
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (started.ok) phoneSpeaker = started.phoneSpeaker;
      else errors.push(started.error);
    }
  }

  return {
    runtime: { phoneMic, phoneSpeaker },
    ...(errors.length === 0 ? {} : { error: errors.join(" ") }),
  };
}
