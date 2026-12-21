import { useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import type { DeviceListResult } from "../../shared/api.js";
import type { ControlHolder, ControlMode } from "../../shared/control.js";
import type { Device } from "../../shared/devices.js";
import { displayName } from "../../shared/devices.js";
import type { DeviceHealth } from "../../shared/health.js";
import type { MacroStep } from "../../shared/macros.js";
import type { Room } from "../../shared/rooms.js";
import type { BroadcastInput } from "../../shared/screen.js";
import { screenKey } from "../../shared/screen.js";
import { CameraStage } from "./CameraStage";
import { DeviceScreen } from "./DeviceScreen";
import { EmptyState } from "./EmptyState";
import { Icon } from "./Icons";
import type { LayoutAction, LayoutState } from "./layout";
import { deviceInGroup, type ManyGroup } from "./many.js";
import { modeLabel, type Mode } from "./modes";
import { presenceOn } from "./presence";
import type { AgentsView } from "./useAgents";
import type { CameraView } from "./useCamera";
import type { ControlView } from "./useControl";
import type { GamesView } from "./useGames";
import type { MacrosView } from "./useMacros";

export interface OpenScreen {
  readonly serial: string;
  readonly display: string;
  readonly room?: Room;
}

export interface RecordingTarget {
  readonly serial: string;
  readonly display: string;
}

export function Stage({
  mode,
  devices,
  result,
  openScreens,
  selected,
  selectedDevice,
  health,
  agents,
  now,
  paused,
  control,
  setControlMode,
  activeSelectedKeys,
  onToggleSelect,
  broadcasting,
  onBroadcastInput,
  onCloseScreen,
  onOpenConnect,
  onUserInput,
  recordingTarget,
  onRecordedStep,
  games,
  camera,
  layout,
  onLayoutAction,
  group,
  firstRun,
  onDismissFirstRun,
  onOpenDevicesSettings,
}: {
  mode: Mode;
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  openScreens: readonly OpenScreen[];
  selected: OpenScreen | undefined;
  selectedDevice: Device | undefined;
  health: readonly DeviceHealth[];
  agents: AgentsView;
  now: number;
  paused: boolean;
  control: ControlView;
  setControlMode: (serial: string, mode: ControlMode) => void;
  activeSelectedKeys: readonly string[];
  onToggleSelect: (key: string) => void;
  broadcasting: boolean;
  onBroadcastInput: (input: BroadcastInput) => void;
  onCloseScreen: (screen: OpenScreen) => void;
  onOpenConnect: () => void;
  onUserInput: (serial: string) => void;
  recordingTarget: RecordingTarget | undefined;
  onRecordedStep: (step: MacroStep) => void;
  games: GamesView;
  camera: CameraView;
  macros: MacrosView;
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
  group: ManyGroup;
  firstRun: boolean;
  onDismissFirstRun: () => void;
  onOpenDevicesSettings: () => void;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [stageNote, setStageNote] = useState<{ readonly ok: boolean; readonly text: string }>();

  const serial = selected?.serial ?? selectedDevice?.serial;
  const controlDevice = serial === undefined ? undefined : control.deviceFor(serial);
  const controlMode: ControlMode = controlDevice?.mode ?? "shared";
  const held = serial !== undefined && control.isHeld(serial);
  const lastAgent = findLastAgent(agents.activity, serial);
  const deviceName = selectedDevice === undefined ? (serial ?? "No device") : displayName(selectedDevice);
  const groupScreens =
    mode === "many"
      ? openScreens.filter((screen) => deviceInGroup(devices.find((device) => device.serial === screen.serial), screen.serial, group))
      : openScreens;
  const activeGroupScreens = groupScreens;

  const title = modeLabel(mode);
  const subtitle = (() => {
    switch (mode) {
      case "use":
        return `${deviceName} · main screen`;
      case "agents":
        return `${deviceName} · ${openScreens.length} open screen${openScreens.length === 1 ? "" : "s"} and cursors`;
      case "camera":
        return `${deviceName} · ${camera.state?.running === true ? (camera.state.audioOnly === true ? "audio only" : "camera") : "preview stopped"}`;
      case "games":
        return `${deviceName} · profile: ${games.active?.name ?? "none"}`;
      case "rescue":
        return `${deviceName} · real phone and emulator twin`;
      case "many":
        return `${activeGroupScreens.length} screen${activeGroupScreens.length === 1 ? "" : "s"} · select tiles to run a macro on several at once`;
    }
  })();

  const toggleFullscreen = (): void => {
    const next = !fullscreen;
    setFullscreen(next);
    void window.ghosthands.setStageFullscreen(next).catch(() => {
      if (next) {
        void document.documentElement.requestFullscreen?.().catch(() => undefined);
      } else {
        void document.exitFullscreen?.().catch(() => undefined);
      }
    });
  };

  const popOut = (): void => {
    if (selected === undefined) return;
    void window.ghosthands.popOutStage({ serial: selected.serial, display: selected.display }).then(
      (outcome) => {
        setStageNote(
          outcome.ok
            ? { ok: true, text: `Opened ${deviceName} in its own window.` }
            : { ok: false, text: outcome.error },
        );
      },
      (error: unknown) => {
        setStageNote({ ok: false, text: error instanceof Error ? error.message : String(error) });
      },
    );
  };

  const takeOver = (): void => {
    if (serial === undefined) return;
    if (controlMode === "you") {
      setControlMode(serial, "shared");
      setStageNote({ ok: true, text: "Released. Agents can act on this device again." });
      return;
    }
    setControlMode(serial, "you");
    setStageNote({ ok: true, text: "You have control. Agents on this device are on hold." });
  };

  const continueAgent = (): void => {
    if (serial === undefined) return;
    if (controlMode === "you") setControlMode(serial, "agents");
    else control.releaseHold(serial);
    setStageNote({ ok: true, text: `${lastAgent?.agentName ?? "Agents"} can act again. Your input still wins.` });
  };

  const release = (): void => {
    if (serial === undefined) return;
    if (controlMode === "you") setControlMode(serial, "shared");
    else control.releaseHold(serial);
    setStageNote({ ok: true, text: "Shared control. Your input still holds agents while you use the device." });
  };

  const noScreens =
    (mode === "use" || mode === "games" || mode === "agents" || mode === "many") &&
    (mode === "use" || mode === "games" ? selected === undefined : activeGroupScreens.length === 0);

  return (
    <main className="shell-stage" aria-label="Stage">
      <div className="stage-head">
        <div className="stage-title-wrap">
          <h1 className="stage-title">{title}</h1>
          <span className="stage-dot" aria-hidden="true" />
          <p className="stage-sub">{subtitle}</p>
        </div>
        <div className="stage-actions">
          {paused && (
            <span className="pause-chip" role="status">
              <span className="dot" />
              Paused · agents and scripts hold
            </span>
          )}
          <button
            type="button"
            className={controlMode === "you" ? "btn takeover-btn active" : "btn takeover-btn"}
            disabled={serial === undefined}
            title="Take over this device (Ctrl+Alt+T)"
            onClick={takeOver}
          >
            <Icon name="pointer" size="sm" />
            <span>{controlMode === "you" ? "Release" : "Take over"}</span>
          </button>
          <div className="stage-tools" role="group" aria-label="Stage tools">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Fit stage to window"
              title="Fit the phone to the window and reset rotation"
              onClick={() => onLayoutAction({ type: "reset-stage" })}
            >
              <Icon name="search" size="sm" />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              aria-pressed={fullscreen}
              title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              onClick={toggleFullscreen}
            >
              <Icon name="fullscreen" size="sm" />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Pop out stage in its own window"
              title="Pop out this screen in its own window"
              disabled={selected === undefined}
              onClick={popOut}
            >
              <Icon name="popout" size="sm" />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Rotate stage view"
              aria-pressed={layout.rotated}
              title="Rotate the view with the phone"
              disabled={mode === "camera" || mode === "rescue" || mode === "many"}
              onClick={() => onLayoutAction({ type: "toggle-rotate" })}
            >
              <Icon name="rotate" size="sm" />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label={layout.panelHidden ? "Show mode panel" : "Hide mode panel"}
              aria-pressed={layout.panelHidden}
              title={layout.panelHidden ? "Show mode panel" : "Hide mode panel"}
              onClick={() => onLayoutAction({ type: "toggle-panel" })}
            >
              <Icon name="layers" size="sm" />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label={layout.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-pressed={layout.sidebarCollapsed}
              title={layout.sidebarCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
              onClick={() => onLayoutAction({ type: "toggle-sidebar" })}
            >
              <Icon name="collapse" size="sm" />
            </button>
          </div>
        </div>
      </div>

      {firstRun && (
        <div className="first-run-card" role="status">
          <p className="small">Ghosthands is free, open source, and needs no account.</p>
          <button type="button" className="btn xs" onClick={onDismissFirstRun}>
            Got it
          </button>
        </div>
      )}

      {stageNote !== undefined && (
        <p className={stageNote.ok ? "small muted stage-note" : "small error-text stage-note"} role="status">
          {stageNote.text}
        </p>
      )}

      <div className={held ? "stage-canvas has-hold" : "stage-canvas"}>
        <div className={`scene scene-${mode}${layout.rotated ? " rotated" : ""}`}>
          {mode === "camera" ? (
            <CameraStage camera={camera} deviceName={deviceName} />
          ) : mode === "rescue" ? null : (
            <>
              {result === undefined && <p className="muted">Looking for devices.</p>}
              {result !== undefined && noScreens && (
                <>
                  {devices.length === 0 ? (
                    <EmptyState title="No phone connected">
                      <p className="body">
                        Plug in an Android phone with USB debugging on, or start an emulator. Ghosthands lists it here as
                        soon as adb sees it.
                      </p>
                      <div className="empty-actions">
                        <button type="button" className="btn primary" onClick={onOpenConnect}>
                          <Icon name="plug" size="sm" /> Connect
                        </button>
                        {result.ok === false && (
                          <button type="button" className="btn" onClick={onOpenDevicesSettings}>
                            Fix adb in settings
                          </button>
                        )}
                      </div>
                    </EmptyState>
                  ) : openScreens.length === 0 ? (
                    <EmptyState title="Pick a device">
                      <p className="body">
                        {mode === "many"
                          ? "Choose a device on the left to open its screen. Open phones and rooms appear here as tiles; select tiles to run a macro or broadcast input."
                          : mode === "games"
                            ? "Choose a device on the left to open its screen and use your game profile."
                            : mode === "agents"
                              ? "Choose a device on the left to see its screen. When an agent you allowed starts working on a device, its screen opens here by itself."
                              : "Choose a device on the left to open its screen. When an agent you allowed starts working on a device, its screen opens here and its cursor stays visible."}
                      </p>
                    </EmptyState>
                  ) : (
                    <EmptyState title="No screens in this group">
                      <p className="body">Pick another group in the Many phones panel, or open a device from the sidebar.</p>
                    </EmptyState>
                  )}
                </>
              )}

              {mode === "agents" && openScreens.length > 0 && (
                <div className="agents-hud" aria-label="Agent presence">
                  <div className="hud-card">
                    <span className="label">Live presence</span>
                    {(agents.state?.connected ?? []).length === 0 ? (
                      <p className="small muted">No agents connected.</p>
                    ) : (
                      (agents.state?.connected ?? []).map((agent) => (
                        <div key={agent.nickname} className="hud-agent">
                          <span className="dot" style={{ background: `var(--agent-${agent.slot})` }} />
                          <div className="hud-agent-copy">
                            <span className="hud-agent-name">{agent.nickname}</span>
                            <span className="hud-agent-sub">
                              {findLastAgent(agents.activity, selected?.serial)?.agentName === agent.nickname
                                ? `Acting on ${deviceName}`
                                : "Connected"}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  {agents.prompts.length > 0 && (
                    <div className="hud-card">
                      <span className="label">Waiting for you</span>
                      <p className="small muted">
                        {agents.prompts.length} request{agents.prompts.length === 1 ? "" : "s"} in Agents.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div
                className={`stage-grid stage-grid-${mode}${mode === "many" ? " many-grid" : ""}`}
                style={
                  mode === "many"
                    ? {
                        gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, activeGroupScreens.length))}, minmax(0, 1fr))`,
                      }
                    : undefined
                }
              >
                  {openScreens.map((screen) => {
                    const key = screenKey(screen.serial, screen.display);
                    const device = devices.find((candidate) => candidate.serial === screen.serial);
                    const deviceHealth = health.find((item) => item.serial === screen.serial);
                    const present: readonly ActivityEntry[] = presenceOn(screen.serial, agents.activity, now, screen.display);
                    const isSelected = selected !== undefined && screenKey(selected.serial, selected.display) === key;
                    const visible =
                      mode === "agents"
                        ? true
                        : mode === "use" || mode === "games"
                          ? isSelected
                          : mode === "many"
                            ? deviceInGroup(device, screen.serial, group)
                            : false;
                    const recordingHere =
                      recordingTarget !== undefined &&
                      recordingTarget.serial === screen.serial &&
                      recordingTarget.display === screen.display;
                    const live =
                      camera.state?.running === true && camera.state.serial === screen.serial
                        ? {
                            mic: camera.state.mic,
                            audioOnly: camera.state.audioOnly === true,
                            startedBy: camera.state.startedBy,
                          }
                        : undefined;
                    const isGrid = mode === "many";
                    return (
                      <DeviceScreen
                        key={key}
                        serial={screen.serial}
                        display={screen.display}
                        {...(screen.room === undefined ? {} : { room: screen.room })}
                        device={device}
                        mode={mode}
                        visible={visible}
                        compact={isGrid}
                        paused={paused}
                        selectable={mode === "many"}
                        selected={activeSelectedKeys.includes(key)}
                        present={present}
                        {...(deviceHealth === undefined ? {} : { health: deviceHealth })}
                        {...(isGrid && broadcasting
                          ? { broadcast: { active: true, onInput: onBroadcastInput } }
                          : {})}
                        onClose={() => onCloseScreen(screen)}
                        onToggleSelect={() => onToggleSelect(key)}
                        {...(live === undefined ? {} : { live })}
                        {...(recordingHere && mode === "use" && recordingTarget !== undefined
                          ? { record: { active: true, onStep: onRecordedStep } }
                          : {})}
                        onUserInput={() => onUserInput(screen.serial)}
                        {...(mode === "games" && games.active !== undefined
                          ? {
                              game: {
                                profile: games.active,
                                editing: games.editing,
                                selectedControlId: games.selectedControlId,
                                onSelectControl: games.selectControl,
                                onUpdateControl: games.updateControl,
                              },
                            }
                          : {})}
                      />
                    );
                  })}
                </div>
            </>
          )}
        </div>

        {held && (
          <div className="hold-bar" role="status" aria-live="polite">
            <div className="hold-text">
              <strong>You have control.</strong>{" "}
              {controlMode === "you"
                ? "Agents on this device are on hold until you release it."
                : `Agents on this device are on hold until you stop for 2 s.${lastAgent === undefined ? "" : ` ${lastAgent.agentName} is waiting.`}`}
            </div>
            <div className="hold-actions">
              {lastAgent !== undefined && (
                <button type="button" className="btn xs primary" onClick={continueAgent}>
                  Let {lastAgent.agentName} continue
                </button>
              )}
              <button type="button" className="btn xs" onClick={release}>
                {controlMode === "you" ? "Release device" : "Release hold"}
              </button>
            </div>
          </div>
        )}

        {mode === "many" && broadcasting && (
          <div className="broadcast-banner" role="status">
            <p className="small">
              Sending input to {activeSelectedKeys.length} selected screen{activeSelectedKeys.length === 1 ? "" : "s"}. Tap a
              tile, or focus a tile and use the keyboard. Taps are mapped by relative position.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

function findLastAgent(activity: readonly ActivityEntry[], serial: string | undefined): ControlHolder | undefined {
  if (serial === undefined) return undefined;
  const entry = activity.find((item) => item.serial === serial && item.agentName !== "you" && item.agentName !== "user");
  if (entry === undefined) return undefined;
  return { agentName: entry.agentName, slot: entry.slot };
}
