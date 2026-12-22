import { useEffect, useState } from "react";
import type { AudioStateEvent } from "../../../shared/audio.js";
import { AudioIcon } from "./icons";
import { LevelMeter } from "./LevelMeter";
import { deviceAudioStatus, toggleDeviceMute, type AudioDeviceGroup, type RoutingState } from "./routing.js";
import { updateRoutingState, useRoutingState } from "./store";
import { usePhoneAudioState } from "./useAudioState";
import "./audio.css";

const NO_GROUPS: readonly AudioDeviceGroup[] = [];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function syncPanelMute(
  deviceKey: string,
  nextState: RoutingState,
  runtime: AudioStateEvent,
): Promise<readonly string[]> {
  const errors: string[] = [];
  const muted = nextState.mutedDeviceKeys.includes(deviceKey);

  if (muted) {
    if (runtime.phoneMic.running && runtime.phoneMic.serial === deviceKey) {
      const stopped = await window.ghosthands
        .stopPhoneMic()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (!stopped.ok) errors.push(stopped.error);
    }
    if (runtime.phoneSpeaker.running && runtime.phoneSpeaker.serial === deviceKey) {
      const stopped = await window.ghosthands
        .stopPhoneSpeaker()
        .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
      if (!stopped.ok) errors.push(stopped.error);
    }
    return errors;
  }

  if (deviceKey.startsWith("switch:")) return errors;
  const links = nextState.links.filter((link) => link.portId.startsWith(`${deviceKey}:`));
  if (links.length === 0) return errors;
  const hasInput = links.some(
    (link) =>
      (link.portId.endsWith(":phone-mic") || link.portId.endsWith(":bluetooth-mic")) &&
      !nextState.mutedTargetIds.includes(link.targetId),
  );
  const hasOutput = links.some(
    (link) =>
      (link.portId.endsWith(":phone-speaker") || link.portId.endsWith(":bluetooth-out")) &&
      !nextState.mutedTargetIds.includes(link.targetId),
  );
  if (hasInput && !runtime.phoneMic.running) {
    const started = await window.ghosthands
      .startPhoneMic(deviceKey)
      .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
    if (!started.ok) errors.push(started.error);
  }
  if (hasOutput && !runtime.phoneSpeaker.running) {
    const started = await window.ghosthands
      .startPhoneSpeaker(deviceKey)
      .catch((cause: unknown) => ({ ok: false as const, error: errorText(cause) }));
    if (!started.ok) errors.push(started.error);
  }
  return errors;
}

export interface PanelAudioButtonProps {
  readonly deviceKey: string;
  readonly onOpen: (deviceKey: string) => void;
  readonly deviceName?: string | undefined;
}

/** The single audio button on a canvas panel: level, state (muted / live / linked) and mute. */
export function PanelAudioButton({ deviceKey, onOpen, deviceName }: PanelAudioButtonProps) {
  const routingState = useRoutingState();
  const audioRuntime = usePhoneAudioState();
  const [error, setError] = useState<string>();

  const status = deviceAudioStatus(deviceKey, NO_GROUPS, routingState, audioRuntime.state);
  const muted = routingState.mutedDeviceKeys.includes(deviceKey);
  const label = status === "muted" ? "Muted" : status === "live" ? "Live" : status === "linked" ? "Linked" : "Idle";
  const name = deviceName ?? deviceKey;

  useEffect(() => {
    if (error === undefined) return;
    const timer = setTimeout(() => setError(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [error]);

  const toggleMute = (): void => {
    const next = updateRoutingState((state) => toggleDeviceMute(state, deviceKey));
    const runtime = audioRuntime.state;
    if (runtime === undefined) return;
    void syncPanelMute(deviceKey, next, runtime).then(
      (errors) => setError(errors[0]),
      (cause: unknown) => setError(errorText(cause)),
    );
  };

  return (
    <div className={`audio-panel-button state-${status}`} data-state={status}>
      <button
        type="button"
        className="audio-panel-open"
        aria-label={`Audio routing for ${name}, ${label.toLowerCase()}`}
        title={`Audio routing: ${label}`}
        onClick={() => onOpen(deviceKey)}
      >
        <LevelMeter active={status === "live"} muted={muted} label="Audio level" compact />
        <span className="audio-panel-label">{label}</span>
      </button>
      <button
        type="button"
        className="audio-panel-mute"
        aria-pressed={muted}
        aria-label={muted ? `Unmute ${name}` : `Mute ${name}`}
        title={muted ? "Unmute" : "Mute"}
        onClick={toggleMute}
      >
        <AudioIcon name={muted ? "speaker-muted" : "speaker"} size="sm" />
      </button>
      {error !== undefined && (
        <span className="sr-only" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
