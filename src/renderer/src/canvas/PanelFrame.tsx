import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PermissionAnswer, PermissionPrompt } from "../../../shared/agents.js";
import type { CameraFacing } from "../../../shared/camera.js";
import { isReady, type Device } from "../../../shared/devices.js";
import { MAIN_DISPLAY, type BroadcastInput } from "../../../shared/screen.js";
import type { AppSettings } from "../../../shared/settings.js";
import { cameraSource, screenSource } from "../../../shared/media.js";
import { deviceColorValue, type DeviceLook } from "../../../shared/looks.js";
import { PanelAudioButton } from "../audio/PanelAudioButton";
import { switchDeviceKey } from "../audio/routing";
import { useFloating } from "../floating";
import { Icon } from "../Icons";
import { DeviceIconGlyph } from "../settings/DeviceIcon";
import { RecordMenu } from "../recording/RecordMenu";
import { startedScreens } from "./started";
import { ScreenView } from "../ScreenView";
import { copyObsAddress, useInObs } from "../media/obsUse";
import { useCamera } from "../useCamera";
import type { DualCameraView } from "../useDualCamera";
import type { ControlView } from "../useControl";
import type { ScreenGameProps } from "../GameOverlay";
import { CameraOptions } from "./CameraOptions";
import { CanvasCameraView } from "./CameraView";
import { DualCanvasCameraView } from "./DualCameraView";
import { SpeakerIcon, WarningIcon, DisplayIcon } from "./CanvasIcons";
import { InlinePermissionPrompt } from "./InlinePrompt";
import type { CanvasPanel, ResizeEdge } from "./layout";
import { CanvasNavBar } from "./NavBar";
import {
  displayForScreenRef,
  facingForScreenRef,
  isDualCameraScreenRef,
  isMainScreenRef,
} from "./screens";
import { SwitchView } from "./SwitchView";
import {
  panelAudioLinks,
  panelAudioState,
  type AudioRoutingState,
} from "./useAudioRouting";
import { usePictureTurn } from "../usePictureTurn";
import type { AgentPoint } from "./useAgentPoints";

export interface PanelPrompt {
  readonly prompt: PermissionPrompt;
  readonly point: AgentPoint;
}

/** This panel's part in "Many phones". Set while that tool is open, for screens that take input. */
export interface PanelMany {
  readonly picked: boolean;
  readonly onToggle: () => void;
  /** Set while input on this panel goes to every ticked screen. */
  readonly onBroadcast: ((input: BroadcastInput) => void) | undefined;
}

export type PanelSourceTarget = "screen" | "front" | "back";

const RESIZE_EDGES: readonly ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
const RESIZE_EDGE_LABELS: Readonly<Record<ResizeEdge, string>> = {
  n: "top",
  s: "bottom",
  e: "right",
  w: "left",
  ne: "top right",
  nw: "top left",
  se: "bottom right",
  sw: "bottom left",
};

export function PanelFrame({
  panel,
  selected,
  device,
  deviceName,
  look,
  onClose,
  doctorWarnings,
  dualCamera,
  audio,
  control,
  audioDefaults,
  cameraProblem,
  game,
  many,
  onOpenGames,
  onCombine,
  inlinePrompts,
  dragging,
  style,
  onSelect,
  onAnswerPrompt,
  onSwitchSource,
  onStartCamera,
  onStopCamera,
  onStartDualCamera,
  onStopDualCamera,
  onUnlock,
  onOpenAudio,
  onOpenWorkspace,
  onUserInput,
  onMoveStart,
  onResizeStart,
}: {
  readonly panel: CanvasPanel;
  readonly selected: boolean;
  readonly device: Device | undefined;
  readonly deviceName: string;
  readonly look: DeviceLook | undefined;
  readonly onClose: () => void;
  readonly doctorWarnings: number;
  readonly dualCamera: DualCameraView;
  readonly audio: AudioRoutingState;
  readonly control: ControlView;
  readonly audioDefaults: AppSettings["audio"];
  readonly cameraProblem: string | undefined;
  /** Game controls on this phone's main screen, while they are in use. */
  readonly game: ScreenGameProps | undefined;
  readonly many: PanelMany | undefined;
  readonly onOpenGames: (panelId: string) => void;
  readonly onCombine: (source: string) => void;
  readonly inlinePrompts: readonly PanelPrompt[];
  readonly dragging: boolean;
  readonly style: CSSProperties;
  readonly onSelect: (panelId: string) => void;
  readonly onAnswerPrompt: (id: string, answer: PermissionAnswer) => void;
  readonly onSwitchSource: (panelId: string, target: PanelSourceTarget) => void;
  /** Resolves to false when the camera did not start. */
  readonly onStartCamera: (serial: string, facing: CameraFacing) => Promise<boolean>;
  readonly onStopCamera: (serial: string) => void;
  readonly onStartDualCamera: (serial: string) => void;
  readonly onStopDualCamera: (serial: string) => void;
  /** Unlock the phone with its saved PIN; shown only when one is saved. */
  readonly onUnlock: ((serial: string) => void) | undefined;
  readonly onOpenAudio: (deviceKey: string) => void;
  readonly onOpenWorkspace: (deviceKey: string) => void;
  readonly onUserInput: (serial: string) => void;
  readonly onMoveStart: (panelId: string, event: ReactPointerEvent<HTMLElement>) => void;
  readonly onResizeStart: (panelId: string, event: ReactPointerEvent<HTMLElement>, edge: ResizeEdge) => void;
}) {
  const screen = panel.screen;
  const display = displayForScreenRef(screen);
  const facing = facingForScreenRef(screen);
  const isSwitch = screen.kind === "switch";
  const isCamera = facing !== undefined;
  const isDisplay = display !== undefined;
  const deviceKey = screen.deviceKey;
  const ready = device !== undefined && isReady(device);
  const mainScreen = isMainScreenRef(screen);
  const [pictureTurn, setPictureTurn] = usePictureTurn(deviceKey, display ?? MAIN_DISPLAY);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [panelSize, setPanelSize] = useState<{ readonly width: number; readonly height: number }>();
  const panelRef = useRef<HTMLElement>(null);
  const [, setStarted] = useState(false);
  const started = startedScreens.has(screen.id);
  const settingsWrapRef = useRef<HTMLDivElement>(null);
  const shareWrapRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const shareMenuRef = useRef<HTMLDivElement>(null);
  useFloating(settingsOpen, settingsWrapRef, settingsMenuRef, "bottom");
  useFloating(shareOpen, shareWrapRef, shareMenuRef, "bottom");

  // A panel counts as small by its rendered size, so the selected tag stays on roomy panels
  // even when they fill a single grid cell of a small grid.
  const isSmall = panelSize !== undefined && (panelSize.width < 250 || panelSize.height < 170);

  useEffect(() => {
    const element = panelRef.current;
    if (element === null) return;
    const measure = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setPanelSize((previous) =>
        previous !== undefined && previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const camera = useCamera(deviceKey);
  const cameraState = camera.state;
  const cameraOnDevice =
    cameraState?.running === true && cameraState.serial === deviceKey && cameraState.audioOnly !== true;
  const dualCameraOnDevice = dualCamera.stateFor(deviceKey).status === "running";
  const cameraLive = cameraOnDevice && facing !== undefined && cameraState?.cameraFacing === facing;
  const sharedWebcam = cameraLive && cameraState?.webcam === true;
  const canBeWebcam = facing !== undefined && !isDualCameraScreenRef(screen) && camera.info?.virtualCamera.available === true;
  const source =
    facing !== undefined
      ? cameraSource(deviceKey, facing)
      : display !== undefined
        ? screenSource(deviceKey, display)
        : undefined;
  const inObs = useInObs(source);
  const [shareNote, setShareNote] = useState<{ readonly ok: boolean; readonly text: string }>();

  const audioState = panelAudioState(audio, cameraState, deviceKey);
  const links = panelAudioLinks(audio, deviceKey);
  const linksText = links === 0 ? "None" : `${links} link${links === 1 ? "" : "s"}`;
  const agentsAllowed = !isSwitch && control.deviceFor(deviceKey).mode !== "you";
  const cameraAudioLive =
    cameraState?.running === true &&
    cameraState.serial === deviceKey &&
    (cameraState.mic || cameraState.phoneSpeaker || cameraState.audioOnly === true);

  useEffect(() => {
    if (!settingsOpen && !shareOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (settingsOpen && settingsWrapRef.current?.contains(target) !== true) setSettingsOpen(false);
      if (shareOpen && shareWrapRef.current?.contains(target) !== true) setShareOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
        setShareOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen, shareOpen]);

  const openShare = (): void => {
    setSettingsOpen(false);
    setShareNote(undefined);
    setShareOpen(true);
  };

  const toggleWebcam = async (): Promise<void> => {
    if (facing === undefined) return;
    setShareNote(undefined);
    if (!cameraLive && !(await onStartCamera(deviceKey, facing))) {
      setShareOpen(false);
      return;
    }
    const outcome = await window.ghosthands.setWebcam(deviceKey, !sharedWebcam);
    if (!outcome.ok) setShareNote({ ok: false, text: outcome.error });
  };

  const copyForObs = async (): Promise<void> => {
    if (source === undefined) return;
    const problem = await copyObsAddress(source);
    setShareNote(
      problem === undefined
        ? { ok: true, text: "Copied. Add a Browser source in OBS and paste it as the URL." }
        : { ok: false, text: problem },
    );
  };

  const startMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest("button, a, input, select, [data-no-drag]") !== null) return;
    onSelect(panel.id);
    onMoveStart(panel.id, event);
  };

  const panelClass = [
    "canvas-panel",
    `kind-${screen.kind}`,
    selected ? "is-selected" : "",
    isSmall ? "is-small" : "",
    dragging ? "is-dragging" : "",
    many?.onBroadcast !== undefined || game !== undefined ? "takes-input" : "",
  ]
    .filter((part) => part !== "")
    .join(" ");

  return (
    <section
      ref={panelRef}
      className={panelClass}
      style={style}
      aria-label={`${screen.title}${screen.subtitle === "" ? "" : `, ${screen.subtitle}`}`}
      data-panel-id={panel.id}
      onPointerDown={() => onSelect(panel.id)}
    >
      {selected && !isSmall && <span className="panel-selected-tag">Selected</span>}
      {selected && isSmall && <span className="panel-selected-dot" aria-hidden="true" />}

      <header className="panel-head">
        <div className="panel-grab" onPointerDown={startMove} title="Drag to move this panel">
          {many !== undefined && (
            <input
              type="checkbox"
              className="panel-tick"
              aria-label={`Tick ${deviceName} for many phones`}
              checked={many.picked}
              onChange={many.onToggle}
            />
          )}
          <span className="panel-device-icon" aria-hidden="true">
            {look !== undefined && !isCamera ? (
              <span style={{ color: deviceColorValue(look.color) }}>
                <DeviceIconGlyph icon={look.icon} size="sm" />
              </span>
            ) : (
              <Icon name={isSwitch ? "gamepad" : isCamera ? "camera" : "phone"} size="sm" />
            )}
          </span>
          <span className="panel-title">{isDisplay ? deviceName : screen.title}</span>
          {screen.subtitle !== "" && <span className="panel-subtitle">{isCamera ? deviceName : screen.subtitle}</span>}
          {mainScreen && doctorWarnings > 0 && (
            <button
              type="button"
              className="panel-doctor-chip"
              title="Open the device doctor"
              onClick={(event) => {
                event.stopPropagation();
                onOpenWorkspace(deviceKey);
              }}
            >
              <WarningIcon size={11} />
              {doctorWarnings} warning{doctorWarnings === 1 ? "" : "s"}
            </button>
          )}
          {many?.onBroadcast !== undefined && (
            <span className="panel-share-chip" title="What you do here goes to every ticked screen">
              <span className="dot live" aria-hidden="true" />
              Linked
            </span>
          )}
          {game !== undefined && (
            <span className="panel-share-chip" title="Keys, mouse and gamepad play on this phone">
              <Icon name="gamepad" size="xs" />
              {game.editing ? "Placing" : "Playing"}
            </span>
          )}
          {inObs && (
            <span className="panel-share-chip" title="OBS is showing this right now">
              <span className="dot live" aria-hidden="true" />
              In OBS
            </span>
          )}
          {sharedWebcam && (
            <span className="panel-share-chip" title="This camera is shared as a webcam">
              <span className="dot live" aria-hidden="true" />
              Webcam: {deviceName}
            </span>
          )}
        </div>

        <div className="panel-head-right">
          <div className="panel-active-icons" aria-hidden="true">
            {(cameraOnDevice || dualCameraOnDevice) && (
              <span className="panel-active-icon live" title="Camera live">
                <Icon name="camera" size="xs" />
              </span>
            )}
            {(audioState !== "muted" || cameraAudioLive) && (
              <span className="panel-active-icon" title="Audio in use">
                <SpeakerIcon size={13} />
              </span>
            )}
          </div>

          <div className="panel-controls">
            {!isSwitch && (
              <div className="panel-source-toggles" role="group" aria-label="Panel source">
                <button
                  type="button"
                  className="panel-ctl"
                  aria-label="Show screen"
                  data-usage={screen.kind === "display" || screen.kind === "virtual" ? "screen-stop" : "screen-start"}
                  aria-pressed={screen.kind === "display" || screen.kind === "virtual"}
                  title="Screen"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSwitchSource(panel.id, "screen");
                  }}
                >
                  <DisplayIcon size={15} />
                </button>
                <button
                  type="button"
                  className="panel-ctl has-side"
                  aria-label="Show front camera"
                  aria-pressed={screen.kind === "front-cam"}
                  title="Front cam"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSwitchSource(panel.id, "front");
                  }}
                >
                  <Icon name="camera" size="sm" />
                  <span className="cam-side" aria-hidden="true">
                    F
                  </span>
                </button>
                <button
                  type="button"
                  className="panel-ctl has-side"
                  aria-label="Show back camera"
                  aria-pressed={screen.kind === "back-cam"}
                  title="Back cam"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSwitchSource(panel.id, "back");
                  }}
                >
                  <Icon name="camera" size="sm" />
                  <span className="cam-side" aria-hidden="true">
                    B
                  </span>
                </button>
              </div>
            )}

            {source !== undefined && (
              <div className="panel-share-wrap" ref={shareWrapRef}>
                <button
                  type="button"
                  className="panel-ctl"
                  aria-label="Share"
                  title="Share"
                  aria-haspopup="menu"
                  aria-expanded={shareOpen}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (shareOpen) setShareOpen(false);
                    else openShare();
                  }}
                >
                  <Icon name="external" size="sm" />
                </button>
                {shareOpen && (
                  <div ref={shareMenuRef} popover="manual" className="panel-popover panel-share-popover" role="menu" aria-label="Share">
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
                        setShareOpen(false);
                        onCombine(source);
                      }}
                    >
                      <span className="pop-row-main">
                        <Icon name="layers" size="sm" />
                        <span>Add to combined camera</span>
                      </span>
                    </button>
                    <p className={shareNote?.ok === false ? "pop-share-desc error-text" : "pop-share-desc"} role="status">
                      {shareNote?.text ?? "Video only."}
                    </p>
                  </div>
                )}
              </div>
            )}

            {isDisplay && started && <RecordMenu serial={deviceKey} display={display} name={deviceName} />}

            {mainScreen && onUnlock !== undefined && (
              <button
                type="button"
                className="panel-ctl"
                aria-label="Unlock with saved PIN"
                title="Unlock with saved PIN"
                onClick={(event) => {
                  event.stopPropagation();
                  onUnlock(deviceKey);
                }}
              >
                <Icon name="key" size="sm" />
              </button>
            )}
            <PanelAudioButton
              deviceKey={isSwitch ? switchDeviceKey(deviceKey) : deviceKey}
              deviceName={deviceName}
              onOpen={onOpenAudio}
            />

            <div className="panel-settings-wrap" ref={settingsWrapRef}>
              <button
                type="button"
                className="panel-ctl"
                aria-label="Panel settings"
                title="Panel settings"
                aria-haspopup="dialog"
                aria-expanded={settingsOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  setShareOpen(false);
                  setSettingsOpen((open) => !open);
                }}
              >
                <Icon name="sliders" size="sm" />
              </button>
              {settingsOpen && (
                <div ref={settingsMenuRef} popover="manual" className="panel-popover panel-settings-popover" role="dialog" aria-label="Panel settings">
                  <button
                    type="button"
                    className="pop-row"
                    onClick={() => {
                      setSettingsOpen(false);
                      onOpenAudio(isSwitch ? switchDeviceKey(deviceKey) : deviceKey);
                    }}
                  >
                    <span className="pop-row-main">
                      <SpeakerIcon size={14} />
                      <span>Audio routing</span>
                    </span>
                    <span className="pop-meta">{linksText}</span>
                  </button>
                  {!isSwitch && (
                    <label className="pop-row pop-toggle">
                      <span className="pop-row-main">
                        <Icon name="shield" size="sm" />
                        <span>Agents allowed</span>
                      </span>
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={agentsAllowed}
                        onChange={(event) => {
                          control.setMode(deviceKey, event.target.checked ? "shared" : "you");
                        }}
                      />
                      <span className="switch" />
                    </label>
                  )}
                  {source !== undefined && (
                    <button type="button" className="pop-row" onClick={openShare}>
                      <span className="pop-row-main">
                        <Icon name="external" size="sm" />
                        <span>Share</span>
                      </span>
                      <span className="pop-meta">{sharedWebcam ? "Webcam on" : inObs ? "In OBS" : ""}</span>
                    </button>
                  )}
                  {display === MAIN_DISPLAY && (
                    <button
                      type="button"
                      className="pop-row"
                      data-usage="games-open"
                      onClick={() => {
                        setSettingsOpen(false);
                        onOpenGames(panel.id);
                      }}
                    >
                      <span className="pop-row-main">
                        <Icon name="gamepad" size="sm" />
                        <span>Game controls</span>
                      </span>
                      <span className="pop-meta">{game === undefined ? "" : "On"}</span>
                    </button>
                  )}
                  {isDisplay && (
                    <button
                      type="button"
                      className="pop-row"
                      onClick={() => {
                        setSettingsOpen(false);
                        void window.ghosthands.popOutStage({ serial: deviceKey, display: display ?? MAIN_DISPLAY });
                      }}
                    >
                      <span className="pop-row-main">
                        <Icon name="popout" size="sm" />
                        <span>Pop out window</span>
                      </span>
                    </button>
                  )}
                  {facing !== undefined && !isDualCameraScreenRef(screen) && (
                    <CameraOptions
                      key={screen.id}
                      serial={deviceKey}
                      facing={facing}
                      audio={audioDefaults}
                      live={cameraLive}
                      stream={camera.stream}
                      onRestart={() => void onStartCamera(deviceKey, facing)}
                    />
                  )}
                  <p className="pop-foot">{isCamera ? "Used by every phone camera on this PC." : "Applies to this panel only."}</p>
                </div>
              )}
            </div>
            <button
              type="button"
              className="panel-ctl"
              aria-label="Close panel"
              title="Close panel"
              onClick={(event) => {
                event.stopPropagation();
                onClose();
              }}
            >
              <Icon name="x" size="sm" />
            </button>
          </div>
        </div>
      </header>

      <div className="panel-body" ref={bodyRef}>
        {!started && (isSwitch || isDisplay) ? (
          <div className="panel-message">
            <strong>Not started</strong>
            <button
              type="button"
              className="btn sm primary"
              onClick={() => {
                startedScreens.add(screen.id);
                setStarted(true);
              }}
            >
              Show screen
            </button>
          </div>
        ) : isSwitch ? (
          <SwitchView ip={deviceKey} name={screen.title} />
        ) : facing !== undefined && isDualCameraScreenRef(screen) ? (
          <DualCanvasCameraView
            serial={deviceKey}
            facing={facing}
            camera={dualCamera}
            deviceName={deviceName}
            onStart={onStartDualCamera}
            onStop={onStopDualCamera}
          />
        ) : facing !== undefined ? (
          <CanvasCameraView
            serial={deviceKey}
            facing={facing}
            camera={camera}
            deviceName={deviceName}
            ready={ready}
            problem={cameraProblem}
            onStart={(serial, side) => void onStartCamera(serial, side)}
            onStop={onStopCamera}
          />
        ) : isDisplay ? (
          device === undefined ? (
            <div className="panel-message">
              <strong>Device disconnected</strong>
              <p className="small">Ghosthands no longer sees this device. Reconnect it, or remove this panel.</p>
            </div>
          ) : !ready ? (
            <div className="panel-message">
              <strong>{device.state === "unauthorized" ? "Allow USB debugging" : "Device not ready"}</strong>
              <p className="small">
                {device.state === "unauthorized"
                  ? "Unlock the phone and accept the USB debugging prompt for this computer."
                  : `adb reports this device as ${device.state}. Reconnect it and try again.`}
              </p>
            </div>
          ) : (
            <ScreenView
              serial={deviceKey}
              display={display ?? MAIN_DISPLAY}
              name={deviceName}
              turn={pictureTurn}
              onUserInput={() => onUserInput(deviceKey)}
              {...(game === undefined ? {} : { game })}
              {...(many?.onBroadcast === undefined ? {} : { broadcast: { active: true, onInput: many.onBroadcast } })}
            />
          )
        ) : null}

        {started && isDisplay && ready && (
          <CanvasNavBar
            serial={deviceKey}
            display={display ?? MAIN_DISPLAY}
            onUserInput={() => onUserInput(deviceKey)}
            onBroadcast={many?.onBroadcast}
            turn={pictureTurn}
            onTurn={setPictureTurn}
          />
        )}

        {inlinePrompts.map((entry, index) => (
          <InlinePermissionPrompt
            key={entry.prompt.id}
            prompt={entry.prompt}
            point={entry.point}
            bodyRef={bodyRef}
            turn={pictureTurn}
            stackIndex={index}
            onAnswer={onAnswerPrompt}
          />
        ))}
      </div>

      {RESIZE_EDGES.map((edge) => (
        <span
          key={edge}
          className={`panel-resize edge-${edge}`}
          role="separator"
          aria-label={`Resize panel from the ${RESIZE_EDGE_LABELS[edge]}`}
          title="Drag to resize"
          data-no-drag="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.stopPropagation();
            onSelect(panel.id);
            onResizeStart(panel.id, event, edge);
          }}
        />
      ))}
    </section>
  );
}
