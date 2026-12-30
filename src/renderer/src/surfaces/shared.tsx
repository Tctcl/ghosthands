import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { CameraFacing } from "../../../shared/camera.js";
import { PanelAudioButton } from "../audio/PanelAudioButton";
import { SpeakerIcon, DisplayIcon } from "../canvas/CanvasIcons";
import { Icon } from "../Icons";
import { useFloating } from "../floating";
import { copyObsAddress, useInObs } from "../media/obsUse";
import { useCamera, type CameraView } from "../useCamera";
import type { ControlView } from "../useControl";
import type { ScreenRef } from "../canvas/screens";
import { panelAudioLinks, panelAudioState, type PanelAudioState } from "../canvas/useAudioRouting";
import type { SurfaceAction, SurfaceControl, SurfaceIndicator } from "./contract";
import type { PanelSourceTarget, SurfaceServices } from "./services";

export interface DeviceSignals {
  readonly camera: CameraView;
  readonly cameraOnDevice: boolean;
  readonly dualCameraOnDevice: boolean;
  readonly cameraAudioLive: boolean;
  readonly audioState: PanelAudioState;
  readonly links: number;
  readonly linksText: string;
  readonly indicators: readonly SurfaceIndicator[];
}

/** The camera, audio and status marks every Android panel shows. */
export function useDeviceSignals(deviceKey: string, services: SurfaceServices): DeviceSignals {
  const camera = useCamera(deviceKey);
  const cameraState = camera.state;
  const cameraOnDevice =
    cameraState?.running === true && cameraState.serial === deviceKey && cameraState.audioOnly !== true;
  const dualCameraOnDevice = services.dualCamera.stateFor(deviceKey).status === "running";
  const cameraAudioLive =
    cameraState?.running === true &&
    cameraState.serial === deviceKey &&
    (cameraState.mic || cameraState.phoneSpeaker || cameraState.audioOnly === true);
  const audioState = panelAudioState(services.audio, cameraState, deviceKey);
  const links = panelAudioLinks(services.audio, deviceKey);
  const linksText = links === 0 ? "None" : `${links} link${links === 1 ? "" : "s"}`;
  const indicators: SurfaceIndicator[] = [];
  if (cameraOnDevice || dualCameraOnDevice) {
    indicators.push({
      id: "camera",
      title: "Camera live",
      icon: <Icon name="camera" size="xs" />,
      live: true,
    });
  }
  if (audioState !== "muted" || cameraAudioLive) {
    indicators.push({
      id: "audio",
      title: "Audio in use",
      icon: <SpeakerIcon size={13} />,
    });
  }
  return {
    camera,
    cameraOnDevice,
    dualCameraOnDevice,
    cameraAudioLive,
    audioState,
    links,
    linksText,
    indicators,
  };
}

export function deviceControl(control: ControlView, deviceKey: string, enabled = true): SurfaceControl {
  const device = control.deviceFor(deviceKey);
  const held = control.isHeld(deviceKey);
  const agent = device.activeAgent;
  const by = !enabled || device.mode === "you" || held ? "you" : agent === undefined ? "nobody" : "agent";
  const allowed = enabled ? (allowedNow: boolean): void => control.setMode(deviceKey, allowedNow ? "shared" : "you") : undefined;
  return {
    ...(by === "agent" && agent !== undefined ? { agent: { name: agent.agentName, slot: agent.slot } } : {}),
    by,
    agentsAllowed: enabled && device.mode !== "you",
    ...(allowed === undefined ? {} : { onAgentsAllowed: allowed }),
  };
}

export function sourceActions(
  screen: ScreenRef,
  panelId: string,
  onSwitchSource: (panelId: string, target: PanelSourceTarget) => void,
): SurfaceAction[] {
  const displayed = screen.kind === "display" || screen.kind === "virtual";
  const group = { id: "source", label: "Panel source", className: "panel-source-toggles" };
  return [
    {
      id: "source-screen",
      label: "Show screen",
      title: "Screen",
      icon: <DisplayIcon size={15} />,
      pressed: displayed,
      usage: displayed ? "screen-stop" : "screen-start",
      group,
      onClick: () => onSwitchSource(panelId, "screen"),
    },
    {
      id: "source-front",
      label: "Show front camera",
      title: "Front cam",
      icon: (
        <>
          <Icon name="camera" size="sm" />
          <span className="cam-side" aria-hidden="true">
            F
          </span>
        </>
      ),
      className: "has-side",
      pressed: screen.kind === "front-cam",
      group,
      onClick: () => onSwitchSource(panelId, "front"),
    },
    {
      id: "source-back",
      label: "Show back camera",
      title: "Back cam",
      icon: (
        <>
          <Icon name="camera" size="sm" />
          <span className="cam-side" aria-hidden="true">
            B
          </span>
        </>
      ),
      className: "has-side",
      pressed: screen.kind === "back-cam",
      group,
      onClick: () => onSwitchSource(panelId, "back"),
    },
  ];
}

export function audioRoutingRow(
  audioKey: string,
  linksText: string,
  services: SurfaceServices,
  closeSettings: (() => void) | undefined,
): ReactNode {
  return (
    <button
      type="button"
      className="pop-row"
      onClick={() => {
        closeSettings?.();
        services.onOpenAudio(audioKey);
      }}
    >
      <span className="pop-row-main">
        <SpeakerIcon size={14} />
        <span>Audio routing</span>
      </span>
      <span className="pop-meta">{linksText}</span>
    </button>
  );
}

export function audioAction(deviceKey: string, deviceName: string, services: SurfaceServices): SurfaceAction {
  return {
    id: "audio",
    label: "Audio routing",
    icon: <Icon name="volume" size="sm" />,
    control: <PanelAudioButton deviceKey={deviceKey} deviceName={deviceName} onOpen={services.onOpenAudio} />,
  };
}

export interface ShareOptions {
  readonly source: string;
  readonly deviceKey: string;
  readonly services: SurfaceServices;
  readonly facing?: CameraFacing;
  readonly cameraLive?: boolean;
  readonly sharedWebcam?: boolean;
  readonly canBeWebcam?: boolean;
  readonly closeSettings?: (() => void) | undefined;
}

export function useShareControl({
  source,
  deviceKey,
  services,
  facing,
  cameraLive = false,
  sharedWebcam = false,
  canBeWebcam = false,
  closeSettings,
}: ShareOptions): {
  readonly action: SurfaceAction;
  readonly settingsRow: ReactNode;
  readonly inObs: boolean;
  readonly close: () => void;
} {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<{ readonly ok: boolean; readonly text: string }>();
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inObs = useInObs(source);
  useFloating(open, wrapRef, menuRef, "bottom");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (wrapRef.current?.contains(target) !== true) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  const openShare = (): void => {
    closeSettings?.();
    setNote(undefined);
    setOpen(true);
  };

  const toggleWebcam = async (): Promise<void> => {
    if (facing === undefined) return;
    setNote(undefined);
    if (!cameraLive && !(await services.onStartCamera(deviceKey, facing))) {
      setOpen(false);
      return;
    }
    const outcome = await window.ghosthands.setWebcam(deviceKey, !sharedWebcam);
    if (!outcome.ok) setNote({ ok: false, text: outcome.error });
  };

  const copyForObs = async (): Promise<void> => {
    const problem = await copyObsAddress(source);
    setNote(
      problem === undefined
        ? { ok: true, text: "Copied. Add a Browser source in OBS and paste it as the URL." }
        : { ok: false, text: problem },
    );
  };

  const action: SurfaceAction = {
    id: "share",
    label: "Share",
    icon: <Icon name="external" size="sm" />,
    control: (
      <div className="panel-share-wrap" ref={wrapRef}>
        <button
          type="button"
          className="panel-ctl"
          aria-label="Share"
          title="Share"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation();
            if (open) setOpen(false);
            else openShare();
          }}
        >
          <Icon name="external" size="sm" />
        </button>
        {open && (
          <div ref={menuRef} popover="manual" className="panel-popover panel-share-popover" role="menu" aria-label="Share">
            <span className="popover-heading">Share</span>
            {canBeWebcam && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={sharedWebcam}
                className="pop-row pop-share-toggle"
                onClick={() => void toggleWebcam()}
              >
                <span className="pop-row-main">
                  <Icon name="video" size="sm" />
                  <span>Use as webcam</span>
                </span>
                <span className={sharedWebcam ? "pop-switch is-on" : "pop-switch"} aria-hidden="true" />
              </button>
            )}
            <button type="button" role="menuitem" className="pop-row" onClick={() => void copyForObs()}>
              <span className="pop-row-main">
                <Icon name="copy" size="sm" />
                <span>Copy address for OBS</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="pop-row"
              onClick={() => {
                setOpen(false);
                services.onCombine(source);
              }}
            >
              <span className="pop-row-main">
                <Icon name="layers" size="sm" />
                <span>Add to combined camera</span>
              </span>
            </button>
            <p className={note?.ok === false ? "pop-share-desc error-text" : "pop-share-desc"} role="status">
              {note?.text ?? "Video only."}
            </p>
          </div>
        )}
      </div>
    ),
  };

  const settingsRow = (
    <button type="button" className="pop-row" onClick={openShare}>
      <span className="pop-row-main">
        <Icon name="external" size="sm" />
        <span>Share</span>
      </span>
      <span className="pop-meta">{sharedWebcam ? "Webcam on" : inObs ? "In OBS" : ""}</span>
    </button>
  );

  return { action, settingsRow, inObs, close };
}
