import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import type { Device } from "../../shared/devices.js";
import { appendRecordedStep, type MacroStep } from "../../shared/macros.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY, screenKey, type BroadcastInput, type ScreenQuality } from "../../shared/screen.js";
import { AgentsPanel } from "./AgentsPanel";
import { CameraPanel } from "./CameraPanel";
import { ConnectWizard } from "./connect/ConnectWizard";
import {
  fallbackMode,
  loadVisibleModes,
  loadWelcomeSeen,
  markWelcomeSeen,
  modeForShortcut,
  normalizeVisibleModes,
  saveVisibleModes,
} from "./disclosure";
import { GamesPanel } from "./GamesPanel";
import { layoutReducer, loadLayout, saveLayout, type LayoutAction, type LayoutState } from "./layout";
import { ManyPanel } from "./ManyPanel";
import { deviceInGroup, type ManyGroup } from "./many";
import { loadMode, saveMode, type Mode } from "./modes";
import { panelId } from "./ModeSwitch";
import { PermissionDialog } from "./PermissionDialog";
import { RescuePanel } from "./rescue/RescuePanel";
import { SettingsDialog } from "./SettingsDialog";
import type { SettingsPageId } from "./settingsPages";
import { Sidebar } from "./Sidebar";
import { Stage, type OpenScreen, type RecordingTarget } from "./Stage";
import { ActivityTimeline } from "./ActivityTimeline";
import { mergeTimeline, userActivityEntry } from "./timeline";
import { TopBar } from "./TopBar";
import { UsePanel } from "./UsePanel";
import { useAgents } from "./useAgents";
import { useCamera } from "./useCamera";
import { useControl } from "./useControl";
import { useDevices } from "./useDevices";
import { useGames } from "./useGames";
import { useHealth } from "./useHealth";
import { useMacros } from "./useMacros";
import { useScreenStats } from "./useScreenStats";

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
    const stored = loadMode(window.localStorage);
    const visible = loadVisibleModes(window.localStorage);
    return visible.includes(stored) ? stored : fallbackMode(visible);
  } catch {
    return "use";
  }
}

function initialLayout(): LayoutState {
  try {
    return loadLayout(window.localStorage);
  } catch {
    return loadLayout({ getItem: () => null, setItem: () => undefined });
  }
}

function initialVisibleModes(): readonly Mode[] {
  try {
    return loadVisibleModes(window.localStorage);
  } catch {
    return ["use"];
  }
}

function initialFirstRun(): boolean {
  try {
    return !loadWelcomeSeen(window.localStorage);
  } catch {
    return true;
  }
}

const NO_DEVICES: readonly Device[] = [];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function App() {
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : NO_DEVICES;
  const health = useHealth();
  const macros = useMacros();
  const stats = useScreenStats();
  const [layout, setLayout] = useState<LayoutState>(initialLayout);
  const [visibleModes, setVisibleModes] = useState<readonly Mode[]>(initialVisibleModes);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [firstRun, setFirstRun] = useState<boolean>(initialFirstRun);
  const [settingsPage, setSettingsPage] = useState<SettingsPageId>();
  const [connectOpen, setConnectOpen] = useState(false);
  const [group, setGroup] = useState<ManyGroup>("all");
  const [userActivity, setUserActivity] = useState<readonly ActivityEntry[]>([]);

  const [recording, setRecording] = useState<RecordingTarget>();
  const recordingRef = useRef<RecordingTarget | undefined>(undefined);
  const recordingSession = useRef(0);
  const recordQueue = useRef<Promise<void>>(Promise.resolve());
  const [draftSteps, setDraftSteps] = useState<readonly MacroStep[]>([]);
  // Screens open only when the user clicks a device or an agent with permission needs one.
  const [openScreens, setOpenScreens] = useState<readonly OpenScreen[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>();
  const [selectedKeys, setSelectedKeys] = useState<readonly string[]>([]);
  const [broadcastActive, setBroadcastActive] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState<string>();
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
  const control = useControl();
  const paused = agents.state?.paused === true;
  const now = useNow();

  const changeMode = useCallback(
    (next: Mode) => {
      if (next !== "use" && recordingRef.current !== undefined) stopRecording();
      if (next !== "many") {
        setBroadcastActive(false);
        setBroadcastMessage(undefined);
      }
      setMode(next);
    },
    [stopRecording],
  );

  useEffect(() => {
    try {
      saveMode(window.localStorage, mode);
    } catch {
      // Storage can be unavailable; the mode still works for this window.
    }
  }, [mode]);

  useEffect(() => {
    try {
      saveVisibleModes(window.localStorage, visibleModes);
    } catch {
      // Storage can be unavailable; the setting still works for this window.
    }
  }, [visibleModes]);

  useEffect(() => {
    try {
      saveLayout(window.localStorage, layout);
    } catch {
      // Storage can be unavailable; the layout still works for this window.
    }
  }, [layout]);

  useEffect(() => {
    document.documentElement.dataset.theme = layout.theme;
    if (layout.motion === "reduced") document.documentElement.dataset.motion = "reduced";
    else delete document.documentElement.dataset.motion;
  }, [layout.theme, layout.motion]);

  const onLayoutAction = useCallback((action: LayoutAction) => {
    setLayout((current) => layoutReducer(current, action));
  }, []);

  const openSettings = useCallback((page: SettingsPageId) => {
    setSettingsPage(page);
  }, []);

  const dismissFirstRun = useCallback(() => {
    setFirstRun(false);
    try {
      markWelcomeSeen(window.localStorage);
    } catch {
      // The notice simply shows again next time.
    }
  }, []);

  const selected = openScreens.find((screen) => screenKey(screen.serial, screen.display) === selectedKey) ?? openScreens[0];
  const selectedDevice =
    devices.find((device) => device.serial === selected?.serial) ?? devices[0];
  const controlSerial = selected?.serial ?? selectedDevice?.serial;
  const controlMode = controlSerial === undefined ? "shared" : control.deviceFor(controlSerial).mode;
  const deviceName = selectedDevice === undefined ? "No device" : selectedDevice.model?.replaceAll("_", " ") ?? selectedDevice.serial;

  const selectDevice = useCallback(
    (serial: string) => {
      openScreen(serial, MAIN_DISPLAY);
    },
    [openScreen],
  );

  const addUserAction = useCallback(
    (summary: string, tool = "user") => {
      if (selected === undefined) return;
      const name = devices.find((device) => device.serial === selected.serial);
      const entry = userActivityEntry({
        time: new Date().toISOString(),
        serial: selected.serial,
        display: selected.display,
        deviceName: name === undefined ? selected.serial : name.model?.replaceAll("_", " ") ?? name.serial,
        summary,
        tool,
      });
      setUserActivity((list) => [entry, ...list].slice(0, 80));
    },
    [selected, devices],
  );

  const noteUserInput = useCallback(
    (serial: string) => {
      control.noteUserInput(serial);
    },
    [control],
  );

  const changeVisibleModes = (next: readonly Mode[]): void => {
    const normalized = normalizeVisibleModes(next);
    setVisibleModes(normalized);
    if (!normalized.includes(mode)) changeMode(fallbackMode(normalized));
  };

  useEffect(() => {
    for (const screen of openScreens) {
      const key = screenKey(screen.serial, screen.display);
      const quality: ScreenQuality = mode === "many" && selectedKey !== key ? "grid" : "full";
      void window.ghosthands.setScreenQuality(screen.serial, screen.display, quality);
    }
  }, [mode, selectedKey, openScreens]);

  const activeSelectedKeys = selectedKeys.filter((key) =>
    openScreens.some((screen) => screenKey(screen.serial, screen.display) === key),
  );
  const groupScreens = openScreens.filter((screen) =>
    deviceInGroup(devices.find((device) => device.serial === screen.serial), screen.serial, group),
  );
  const selectedInGroup = activeSelectedKeys.filter((key) =>
    groupScreens.some((screen) => screenKey(screen.serial, screen.display) === key),
  );
  const allSelected =
    groupScreens.length > 0 &&
    groupScreens.every((screen) => activeSelectedKeys.includes(screenKey(screen.serial, screen.display)));
  const broadcasting = mode === "many" && broadcastActive && activeSelectedKeys.length > 0;

  const toggleSelect = useCallback((key: string) => {
    setSelectedKeys((current) => {
      const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
      if (next.length === 0) {
        setBroadcastActive(false);
        setBroadcastMessage(undefined);
      }
      return next;
    });
  }, []);

  const broadcastToSelected = useCallback(
    (input: BroadcastInput): void => {
      const chosen = new Set(activeSelectedKeys);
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
    [openScreens, activeSelectedKeys],
  );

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

  const pendingPrompt = agents.prompts[0];
  const timelineEntries = mergeTimeline(agents.activity, userActivity, 120);

  const openConnect = useCallback(() => setConnectOpen(true), []);
  const closeConnect = useCallback(() => setConnectOpen(false), []);

  const openRequests = (): void => {
    if (!visibleModes.includes("agents")) {
      setVisibleModes(normalizeVisibleModes([...visibleModes, "agents"]));
    }
    changeMode("agents");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const typing = isTypingTarget(event.target);
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && event.altKey && event.code === "KeyT") {
        if (controlSerial === undefined) return;
        event.preventDefault();
        control.setMode(controlSerial, controlMode === "you" ? "shared" : "you");
        return;
      }
      if (typing) return;
      if (ctrl && event.altKey && event.code === "KeyN") {
        event.preventDefault();
        setConnectOpen(true);
        return;
      }
      if (ctrl && event.key === ",") {
        event.preventDefault();
        setSettingsPage("agents");
        return;
      }
      if (ctrl && event.code === "KeyB") {
        event.preventDefault();
        onLayoutAction({ type: "toggle-sidebar" });
        return;
      }
      if (ctrl && /^[1-6]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        const next = modeForShortcut(visibleModes, index);
        if (next !== undefined) {
          event.preventDefault();
          changeMode(next);
        }
        return;
      }
      if (event.key === "Escape" && settingsPage === undefined && !connectOpen) {
        const phone = document.querySelector<HTMLElement>(".phone");
        if (phone !== null && phone.contains(document.activeElement)) {
          phone.blur();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    controlSerial,
    controlMode,
    control,
    visibleModes,
    settingsPage,
    connectOpen,
    changeMode,
    onLayoutAction,
  ]);

  return (
    <div
      className="shell"
      data-sidebar={layout.sidebarCollapsed ? "collapsed" : "expanded"}
      data-panel={layout.panelHidden ? "hidden" : "shown"}
      data-mode={mode}
    >
      <TopBar
        mode={mode}
        visibleModes={visibleModes}
        onModeChange={changeMode}
        onVisibleModesChange={changeVisibleModes}
        devices={devices}
        selectedSerial={selectedDevice?.serial}
        onDeviceSelect={selectDevice}
        controlMode={controlMode}
        controlDisabled={controlSerial === undefined}
        onControlModeChange={(next) => {
          if (controlSerial !== undefined) control.setMode(controlSerial, next);
        }}
        paused={paused}
        onTogglePause={() => void window.ghosthands.setPaused(!paused)}
        requestCount={agents.prompts.length}
        onOpenRequests={openRequests}
        onOpenConnect={openConnect}
        onOpenSettings={openSettings}
      />

      <Sidebar
        result={result}
        devices={devices}
        openScreens={openScreens}
        rooms={agents.rooms}
        selectedSerial={selectedDevice?.serial}
        health={health.health}
        stats={stats}
        activity={agents.activity}
        now={now}
        camera={camera.state}
        collapsed={layout.sidebarCollapsed}
        onOpen={(serial, display, room) => openScreen(serial, display ?? MAIN_DISPLAY, room)}
        onToggleCollapse={() => onLayoutAction({ type: "toggle-sidebar" })}
        onOpenDevicesSettings={() => openSettings("devices")}
      />

      <div className="shell-workspace">
        <Stage
          mode={mode}
          devices={devices}
          result={result}
          openScreens={openScreens}
          selected={selected}
          selectedDevice={selectedDevice}
          health={health.health}
          agents={agents}
          now={now}
          paused={paused}
          control={control}
          setControlMode={(serial, next) => control.setMode(serial, next)}
          activeSelectedKeys={activeSelectedKeys}
          onToggleSelect={toggleSelect}
          broadcasting={broadcasting}
          onBroadcastInput={broadcastToSelected}
          onCloseScreen={userCloseScreen}
          onOpenConnect={openConnect}
          onUserInput={noteUserInput}
          recordingTarget={recording}
          onRecordedStep={onRecordedStep}
          games={games}
          camera={camera}
          macros={macros}
          layout={layout}
          onLayoutAction={onLayoutAction}
          group={group}
          firstRun={firstRun}
          onDismissFirstRun={dismissFirstRun}
          onOpenDevicesSettings={() => openSettings("devices")}
        />

        {!layout.panelHidden && (
          <aside
            className="shell-mode-panel"
            id={panelId(mode)}
            role="tabpanel"
            aria-labelledby={`mode-tab-${mode}`}
            aria-label="Mode panel"
          >
            {mode === "use" && (
              <UsePanel
                serial={selected?.serial}
                display={selected?.display}
                deviceName={deviceName}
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
                onRotate={() => onLayoutAction({ type: "toggle-rotate" })}
                onUserAction={addUserAction}
              />
            )}
            {mode === "agents" && (
              <AgentsPanel
                state={agents.state}
                prompts={agents.prompts}
                activity={agents.activity}
                now={now}
                onAnswer={(id, answer) => agents.answer(id, answer)}
                onConfigureAgents={() => openSettings("configure")}
              />
            )}
            {mode === "camera" && (
              <CameraPanel
                devices={devices}
                result={result}
                camera={camera}
                preferredSerial={selectedDevice?.serial}
              />
            )}
            {mode === "games" && <GamesPanel games={games} />}
            {mode === "rescue" && <RescuePanel devices={devices} result={result} macros={macros} />}
            {mode === "many" && (
              <ManyPanel
                openCount={groupScreens.length}
                selectedCount={selectedInGroup.length}
                allSelected={allSelected}
                group={group}
                onGroupChange={setGroup}
                onSelectAll={() => {
                  setSelectedKeys(groupScreens.map((screen) => screenKey(screen.serial, screen.display)));
                }}
                onClearSelection={() => {
                  setSelectedKeys([]);
                  setBroadcastActive(false);
                  setBroadcastMessage(undefined);
                }}
                macros={macros}
                selectedMacroId={selectedMacroId}
                onSelectMacro={setBulkMacroId}
                bulkRunning={bulkRunning}
                bulkMessage={bulkMessage}
                onRunBulk={() => void runBulk()}
                broadcasting={broadcasting}
                broadcastMessage={broadcastMessage}
                onToggleBroadcast={() => {
                  setBroadcastMessage(undefined);
                  setBroadcastActive((current) => (activeSelectedKeys.length === 0 ? false : !current));
                }}
                health={health.health}
              />
            )}
          </aside>
        )}
      </div>

      <ActivityTimeline
        activity={timelineEntries}
        collapsed={layout.timelineCollapsed}
        onToggleCollapse={() => onLayoutAction({ type: "toggle-timeline" })}
      />

      {pendingPrompt !== undefined && (
        <PermissionDialog prompt={pendingPrompt} onAnswer={(answer) => agents.answer(pendingPrompt.id, answer)} />
      )}

      {settingsPage !== undefined && (
        <SettingsDialog
          page={settingsPage}
          onPageChange={setSettingsPage}
          onClose={() => setSettingsPage(undefined)}
          agents={agents}
          devices={devices}
          result={result}
          health={health.health}
          onRefreshHealth={health.refresh}
          layout={layout}
          onLayoutAction={onLayoutAction}
        />
      )}

      {connectOpen && <ConnectWizard onClose={closeConnect} />}
    </div>
  );
}
