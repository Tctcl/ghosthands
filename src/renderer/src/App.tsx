import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { appendRecordedStep, type MacroStep } from "../../shared/macros.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY, screenKey, type BroadcastInput, type ScreenQuality } from "../../shared/screen.js";
import { CameraPage } from "./CameraPage";
import { ConnectionDialog } from "./ConnectionDialog";
import { DeviceScreen } from "./DeviceScreen";
import { EmptyState } from "./EmptyState";
import { GamesPanel } from "./GamesPanel";
import { loadMode, saveMode, type Mode } from "./modes";
import { MacrosPanel } from "./MacrosPanel";
import { panelId } from "./ModeSwitch";
import { PermissionDialog } from "./PermissionDialog";
import { ConfigureDialog } from "./ConfigureDialog";
import { presenceOn } from "./presence";
import { RescuePage } from "./RescuePage";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { useAgents } from "./useAgents";
import { useCamera } from "./useCamera";
import { useDevices } from "./useDevices";
import { useGames } from "./useGames";
import { useHealth } from "./useHealth";
import { useMacros } from "./useMacros";

interface OpenScreen {
  readonly serial: string;
  readonly display: string;
  readonly room?: Room;
}

interface RecordingTarget {
  readonly serial: string;
  readonly display: string;
}

/** The current time, refreshed every 15 seconds, for presence badges. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function initialMode(): Mode {
  try {
    return loadMode(window.localStorage);
  } catch {
    return "agents";
  }
}

export function App() {
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : [];
  const health = useHealth();
  const macros = useMacros();
  const [recording, setRecording] = useState<RecordingTarget>();
  const recordingRef = useRef<RecordingTarget | undefined>(undefined);
  const recordingSession = useRef(0);
  const recordQueue = useRef<Promise<void>>(Promise.resolve());
  const [draftSteps, setDraftSteps] = useState<readonly MacroStep[]>([]);
  // Screens open only when the user clicks a device or an agent with permission needs one.
  const [openScreens, setOpenScreens] = useState<readonly OpenScreen[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [gridFocusKey, setGridFocusKey] = useState<string>();
  const [selectedKeys, setSelectedKeys] = useState<readonly string[]>([]);
  const [broadcastActive, setBroadcastActive] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState<string>();
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [bulkMacroId, setBulkMacroId] = useState("");
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const stopRecording = useCallback(() => {
    recordingRef.current = undefined;
    setRecording(undefined);
  }, []);
  const openScreen = useCallback(
    (serial: string, display: string = MAIN_DISPLAY, room?: Room) => {
      const key = screenKey(serial, display);
      setOpenScreens((list) => {
        const index = list.findIndex((screen) => screenKey(screen.serial, screen.display) === key);
        if (index === -1) {
          return [...list, { serial, display, ...(room === undefined ? {} : { room }) }];
        }
        if (room === undefined) return list;
        return list.map((screen, i) => (i === index ? { serial, display, room } : screen));
      });
      setSelectedKey(key);
      if (
        recordingRef.current !== undefined &&
        (recordingRef.current.serial !== serial || recordingRef.current.display !== display)
      ) {
        stopRecording();
      }
    },
    [stopRecording],
  );
  const closeScreen = useCallback(
    (serial: string, display: string) => {
      const key = screenKey(serial, display);
      setOpenScreens((list) => list.filter((screen) => screenKey(screen.serial, screen.display) !== key));
      setSelectedKey((selected) => (selected === key ? undefined : selected));
      setGridFocusKey((current) => (current === key ? undefined : current));
      if (selectedKeys.includes(key)) {
        const remaining = selectedKeys.filter((item) => item !== key);
        setSelectedKeys(remaining);
        if (remaining.length === 0) {
          setBroadcastActive(false);
          setBroadcastMessage(undefined);
        }
      }
      if (
        recordingRef.current !== undefined &&
        recordingRef.current.serial === serial &&
        recordingRef.current.display === display
      ) {
        stopRecording();
      }
    },
    [selectedKeys, stopRecording],
  );
  const selectForAgent = useCallback(
    (serial: string, display: string) => {
      setSelectedKey(screenKey(serial, display));
      if (
        recordingRef.current !== undefined &&
        (recordingRef.current.serial !== serial || recordingRef.current.display !== display)
      ) {
        stopRecording();
      }
    },
    [stopRecording],
  );
  const agents = useAgents(openScreen, closeScreen, selectForAgent);
  const camera = useCamera();
  const paused = agents.state?.paused === true;
  const changeMode = (next: Mode): void => {
    if (next !== "use" && recordingRef.current !== undefined) stopRecording();
    if (next !== "grid") {
      setGridFocusKey(undefined);
      setBroadcastActive(false);
      setBroadcastMessage(undefined);
    }
    setMode(next);
  };
  useEffect(() => {
    try {
      saveMode(window.localStorage, mode);
    } catch {
      // Storage can be unavailable; the mode still works for this window.
    }
  }, [mode]);
  const [configureClients, setConfigureClients] = useState<Awaited<ReturnType<typeof window.ghosthands.listClients>>>();
  const now = useNow();
  // Derive the effective focus and selection during render, so closes never leave a stale key behind.
  const activeGridFocusKey =
    gridFocusKey !== undefined && openScreens.some((screen) => screenKey(screen.serial, screen.display) === gridFocusKey)
      ? gridFocusKey
      : undefined;
  const activeSelectedKeys = selectedKeys.filter((key) =>
    openScreens.some((screen) => screenKey(screen.serial, screen.display) === key),
  );

  // Grid tiles ask scrcpy for a smaller, slower stream; a focused tile and other modes use full quality.
  useEffect(() => {
    for (const screen of openScreens) {
      const key = screenKey(screen.serial, screen.display);
      const quality: ScreenQuality =
        mode === "grid" && (activeGridFocusKey === undefined || activeGridFocusKey !== key) ? "grid" : "full";
      void window.ghosthands.setScreenQuality(screen.serial, screen.display, quality);
    }
  }, [mode, activeGridFocusKey, openScreens]);

  const toggleSelect = useCallback(
    (key: string) => {
      const next = selectedKeys.includes(key)
        ? selectedKeys.filter((item) => item !== key)
        : [...selectedKeys, key];
      setSelectedKeys(next);
      if (next.length === 0) {
        setBroadcastActive(false);
        setBroadcastMessage(undefined);
      }
    },
    [selectedKeys],
  );

  const openConfigureAgents = (): void => {
    void window.ghosthands.listClients().then((list) => setConfigureClients(list));
  };

  const broadcasting = mode === "grid" && broadcastActive && activeSelectedKeys.length > 0;

  const broadcastToSelected = useCallback(
    (input: BroadcastInput): void => {
      const chosen = new Set(selectedKeys);
      const targets = openScreens
        .filter((screen) => chosen.has(screenKey(screen.serial, screen.display)))
        .map((screen) => ({ serial: screen.serial, display: screen.display }));
      if (targets.length === 0) return;
      void window.ghosthands.broadcastInput(targets, input).then(
        (outcome) => {
          const failures = outcome.results.filter((item) => !item.ok);
          if (failures.length === 0) {
            setBroadcastMessage(undefined);
            return;
          }
          const okCount = outcome.results.length - failures.length;
          const first = failures[0];
          setBroadcastMessage(
            `Input reached ${okCount} of ${outcome.results.length} selected screens.${
              first === undefined ? "" : ` ${first.serial}: ${first.error ?? "It failed."}`
            }`,
          );
        },
        (error: unknown) => {
          setBroadcastMessage(error instanceof Error ? error.message : String(error));
        },
      );
    },
    [openScreens, selectedKeys],
  );

  const selected = openScreens.find((screen) => screenKey(screen.serial, screen.display) === selectedKey) ?? openScreens[0];
  const games = useGames(selected?.serial, mode === "games");

  const startRecording = useCallback(() => {
    if (selected === undefined) return;
    recordingSession.current += 1;
    const target: RecordingTarget = { serial: selected.serial, display: selected.display };
    recordingRef.current = target;
    setDraftSteps([]);
    setRecording(target);
  }, [selected]);

  const discardDraft = useCallback(() => {
    recordingSession.current += 1;
    recordingRef.current = undefined;
    setRecording(undefined);
    setDraftSteps([]);
  }, []);

  const onRecordedStep = useCallback((step: MacroStep) => {
    const target = recordingRef.current;
    if (target === undefined) return;
    const session = recordingSession.current;
    recordQueue.current = recordQueue.current.then(async () => {
      if (recordingSession.current !== session) return;
      let finalStep = step;
      if (step.kind === "tap" || step.kind === "swipe") {
        const point = step.kind === "tap" ? step.position : step.from;
        try {
          const macroTarget = await window.ghosthands.macroTargetAt(target.serial, point);
          if (macroTarget !== undefined) finalStep = { ...step, target: macroTarget };
        } catch {
          // Keep the stored position as the fallback.
        }
      }
      if (recordingSession.current !== session) return;
      setDraftSteps((previous) => appendRecordedStep(previous, finalStep));
    });
  }, []);

  const userCloseScreen = (screen: OpenScreen): void => {
    if (screen.room !== undefined && !screen.room.fallback) {
      void window.ghosthands.closeRoom(screen.room.id);
    }
    closeScreen(screen.serial, screen.display);
  };

  const selectedMacro = macros.macros.find((macro) => macro.id === bulkMacroId) ?? macros.macros[0];
  const selectedMacroId = selectedMacro?.id ?? "";
  const allSelected =
    openScreens.length > 0 &&
    openScreens.every((screen) => activeSelectedKeys.includes(screenKey(screen.serial, screen.display)));

  const runBulk = async (): Promise<void> => {
    if (selectedMacro === undefined || activeSelectedKeys.length === 0) return;
    const targets = openScreens
      .filter((screen) => activeSelectedKeys.includes(screenKey(screen.serial, screen.display)))
      .map((screen) => ({ serial: screen.serial, display: screen.display }));
    if (targets.length === 0) return;
    setBulkRunning(true);
    setBulkMessage(undefined);
    try {
      const outcome = await macros.runMany(targets, selectedMacro.id);
      if (!outcome.ok) {
        setBulkMessage({ ok: false, text: outcome.error });
        return;
      }
      const okCount = outcome.results.filter((item) => item.ok).length;
      const failures = outcome.results
        .filter((item) => !item.ok)
        .map((item) => {
          const where = item.display === MAIN_DISPLAY ? item.serial : `${item.serial} (${item.display})`;
          const failed = item.result?.failedStep;
          const reason =
            item.error ??
            (failed === undefined ? "stopped early" : `step ${failed.index} (${failed.kind}): ${failed.error}`);
          return `${where}: ${reason}`;
        });
      if (failures.length === 0) {
        setBulkMessage({
          ok: true,
          text: `Ran ${selectedMacro.name} on ${okCount} screen${okCount === 1 ? "" : "s"}.`,
        });
      } else {
        setBulkMessage({
          ok: false,
          text: `Ran ${selectedMacro.name} on ${okCount} of ${outcome.results.length} screens. ${failures.join("; ")}`,
        });
      }
    } catch (error) {
      setBulkMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBulkRunning(false);
    }
  };

  const columns = openScreens.length <= 3 ? Math.max(1, openScreens.length) : Math.ceil(Math.sqrt(openScreens.length));
  const rows = Math.max(1, Math.ceil(openScreens.length / columns));
  const prompt = agents.prompts[0];
  const offlineCount = (() => {
    const offline = new Set(devices.filter((device) => device.state === "offline").map((device) => device.serial));
    for (const screen of openScreens) {
      const device = devices.find((candidate) => candidate.serial === screen.serial);
      if (device === undefined || device.state === "offline") offline.add(screen.serial);
    }
    return offline.size;
  })();
  const fallbackRooms = agents.rooms.filter((room) => room.fallback);

  const gridStyle: CSSProperties | undefined =
    mode === "agents" && openScreens.length > 0
      ? {
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          gap: "var(--space-4)",
        }
      : undefined;
  const bodyClass =
    mode === "agents"
      ? "main-body agents-body"
      : mode === "grid"
        ? "main-body grid-body"
        : mode === "use"
          ? "main-body use-body"
          : mode === "rescue"
            ? "main-body rescue-body"
            : mode === "camera"
              ? "main-body camera-body"
              : mode === "games"
                ? "main-body use-body games-body"
                : "main-body placeholder-body";
  const noScreens = (mode === "agents" || mode === "grid") && openScreens.length === 0;

  return (
    <div className="app">
      <TopBar
        mode={mode}
        onModeChange={changeMode}
        paused={paused}
        onTogglePause={() => void window.ghosthands.setPaused(!paused)}
      />
      {paused && (
        <p className="paused-banner body" role="status">
          All agents are paused. Their tool calls are refused until you resume.
        </p>
      )}
      <div
        className="workspace"
        role="tabpanel"
        id={panelId(mode)}
        aria-labelledby={`mode-tab-${mode}`}
      >
        <Sidebar
          result={result}
          devices={devices}
          openScreens={openScreens}
          rooms={agents.rooms}
          onOpen={openScreen}
          agents={agents}
          camera={camera.state}
          onConfigureAgents={openConfigureAgents}
          onCheckConnection={() => setConnectionOpen(true)}
        />
        <main className="main">
          {mode === "agents" && (
            <header className="main-head">
              <h1 className="heading">Screens</h1>
              <span className="muted small">
                {openScreens.length === 0 ? "none open" : `${openScreens.length} open`}
              </span>
            </header>
          )}
          {mode === "grid" && (
            <header className="main-head">
              <h1 className="heading">Grid</h1>
              <span className="muted small">
                {openScreens.length === 0 ? "none open" : `${openScreens.length} open`}
              </span>
              <span className={`small grid-offline ${offlineCount > 0 ? "has-offline" : "muted"}`}>
                <span className={`dot ${offlineCount > 0 ? "warn" : "ready"}`} />
                {offlineCount} offline
              </span>
              <button type="button" className="button compact" onClick={() => setConnectionOpen(true)}>
                Check connection
              </button>
              {activeGridFocusKey !== undefined && (
                <button type="button" className="button compact" onClick={() => setGridFocusKey(undefined)}>
                  Back to grid
                </button>
              )}
            </header>
          )}
          {mode === "grid" && openScreens.length > 0 && (
            <div className="bulk-bar" role="region" aria-label="Bulk actions">
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  const next = allSelected
                    ? []
                    : openScreens.map((screen) => screenKey(screen.serial, screen.display));
                  setSelectedKeys(next);
                  if (next.length === 0) {
                    setBroadcastActive(false);
                    setBroadcastMessage(undefined);
                  }
                }}
              >
                {allSelected ? "Clear selection" : "Select all"}
              </button>
              <span className="small muted">{activeSelectedKeys.length} selected</span>
              <label className="small bulk-field">
                Macro
                <select
                  className="macro-input bulk-select"
                  value={selectedMacroId}
                  disabled={macros.macros.length === 0 || bulkRunning}
                  onChange={(event) => setBulkMacroId(event.target.value)}
                >
                  {macros.macros.length === 0 ? (
                    <option value="">No macros saved</option>
                  ) : (
                    macros.macros.map((macro) => (
                      <option key={macro.id} value={macro.id}>
                        {macro.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <button
                type="button"
                className="button compact primary"
                disabled={activeSelectedKeys.length === 0 || selectedMacroId === "" || bulkRunning}
                onClick={() => void runBulk()}
              >
                {bulkRunning ? "Running" : "Run on selected"}
              </button>
              <button
                type="button"
                className={broadcasting ? "button compact broadcast-toggle active" : "button compact broadcast-toggle"}
                aria-pressed={broadcasting}
                disabled={activeSelectedKeys.length === 0 && !broadcasting}
                onClick={() => {
                  setBroadcastMessage(undefined);
                  setBroadcastActive((current) => (activeSelectedKeys.length === 0 ? false : !current));
                }}
              >
                Send input to selected
              </button>
              {bulkMessage !== undefined && (
                <span className={bulkMessage.ok ? "small muted bulk-status" : "small error-text bulk-status"} role="status">
                  {bulkMessage.text}
                </span>
              )}
            </div>
          )}
          {mode === "grid" && broadcasting && (
            <div className="broadcast-banner" role="status">
              <p className="small broadcast-text">
                Sending input to {activeSelectedKeys.length} selected screen{activeSelectedKeys.length === 1 ? "" : "s"}.
                Tap a tile, or focus a tile and use the keyboard. Taps are mapped by relative position.
              </p>
              {broadcastMessage !== undefined && <p className="small error-text">{broadcastMessage}</p>}
            </div>
          )}
          {mode === "grid" && fallbackRooms.length > 0 && (
            <div className="room-fallback-notes">
              {fallbackRooms.map((room) => (
                <p key={room.id} className="small muted room-fallback-note">
                  {room.app}: {room.message ?? "Opened on the main screen because virtual displays aren't supported."}
                </p>
              ))}
            </div>
          )}
          <div className={bodyClass} style={gridStyle}>
            {mode === "rescue" && <RescuePage devices={devices} result={result} macros={macros} />}
            <CameraPage devices={devices} result={result} camera={camera} hidden={mode !== "camera"} />
            {result === undefined && <p className="muted">Looking for devices.</p>}
            {result !== undefined &&
              (noScreens || ((mode === "use" || mode === "games") && selected === undefined)) &&
              (devices.length > 0 ? (
                <EmptyState title="Pick a device">
                  <p className="body">
                    {mode === "use"
                      ? "Choose a device on the left to open its screen. When an agent you allowed starts working on a device, its screen opens here and its cursor stays visible."
                      : mode === "grid"
                        ? "Choose a device on the left to open its screen. Open phones and rooms appear here as reduced tiles; select tiles to run a macro on several at once."
                        : mode === "games"
                          ? "Choose a device on the left to open its screen and use your game profile."
                          : "Choose a device on the left to see its screen. When an agent you allowed starts working on a device, its screen opens here by itself."}
                  </p>
                </EmptyState>
              ) : (
                <EmptyState title="No phone connected">
                  <p className="body">
                    Plug in an Android phone with USB debugging on, or start an emulator. Ghosthands lists it here as
                    soon as adb sees it.
                  </p>
                </EmptyState>
              ))}
            {openScreens.map((screen) => {
              const key = screenKey(screen.serial, screen.display);
              const device = devices.find((d) => d.serial === screen.serial);
              const deviceHealth = health.health.find((item) => item.serial === screen.serial);
              const present: readonly ActivityEntry[] = presenceOn(screen.serial, agents.activity, now, screen.display);
              const isGrid = mode === "grid";
              const focused = isGrid && activeGridFocusKey === key;
              const visible =
                mode === "agents"
                  ? true
                  : mode === "use" || mode === "games"
                    ? selected !== undefined && screenKey(selected.serial, selected.display) === key
                    : mode === "grid"
                      ? activeGridFocusKey === undefined || focused
                      : false;
              const recordingHere =
                mode === "use" &&
                recording !== undefined &&
                recording.serial === screen.serial &&
                recording.display === screen.display;
              const focus = isGrid && !focused ? () => setGridFocusKey(key) : undefined;
              const live =
                camera.state?.running === true && camera.state.serial === screen.serial
                  ? {
                      mic: camera.state.mic,
                      audioOnly: camera.state.audioOnly === true,
                      startedBy: camera.state.startedBy,
                    }
                  : undefined;
              return (
                <DeviceScreen
                  key={key}
                  serial={screen.serial}
                  display={screen.display}
                  {...(screen.room === undefined ? {} : { room: screen.room })}
                  device={device}
                  mode={mode}
                  visible={visible}
                  compact={isGrid && !focused}
                  focused={focused}
                  paused={paused}
                  selectable={isGrid}
                  selected={activeSelectedKeys.includes(key)}
                  present={present}
                  {...(deviceHealth === undefined ? {} : { health: deviceHealth })}
                  {...(isGrid && broadcasting
                    ? { broadcast: { active: true, onInput: broadcastToSelected } }
                    : {})}
                  onClose={() => userCloseScreen(screen)}
                  {...(focus === undefined ? {} : { onFocus: focus })}
                  onToggleSelect={() => toggleSelect(key)}
                  {...(live === undefined ? {} : { live })}
                  {...(recordingHere ? { record: { active: true, onStep: onRecordedStep } } : {})}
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
            {mode === "use" && (
              <MacrosPanel
                serial={selected?.serial}
                display={selected?.display}
                devices={devices}
                macros={macros}
                recording={
                  recording !== undefined &&
                  selected !== undefined &&
                  recording.serial === selected.serial &&
                  recording.display === selected.display
                }
                draftSteps={draftSteps}
                onStartRecording={startRecording}
                onStopRecording={stopRecording}
                onDraftStepsChange={setDraftSteps}
                onDiscardDraft={discardDraft}
              />
            )}
            {mode === "games" && <GamesPanel games={games} />}
          </div>
        </main>
      </div>
      {prompt !== undefined && <PermissionDialog prompt={prompt} onAnswer={(answer) => agents.answer(prompt.id, answer)} />}
      {configureClients !== undefined && (
        <ConfigureDialog
          clients={configureClients}
          onApply={(ids) => window.ghosthands.configureClients(ids)}
          onClose={() => setConfigureClients(undefined)}
        />
      )}
      {connectionOpen && (
        <ConnectionDialog
          devices={devices}
          result={result}
          health={health.health}
          onRefresh={health.refresh}
          onClose={() => setConnectionOpen(false)}
        />
      )}
    </div>
  );
}
