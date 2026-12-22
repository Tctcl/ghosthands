import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import type { PopoutStageEvent, SettingsUpdateResult } from "../../shared/api.js";
import type { Device } from "../../shared/devices.js";
import { appendRecordedStep, type MacroStep } from "../../shared/macros.js";
import type { DeviceOrientation } from "../../shared/orientation.js";
import type { Room } from "../../shared/rooms.js";
import { DEFAULT_APP_SETTINGS, type AppSettings } from "../../shared/settings.js";
import { MAIN_DISPLAY, screenKey, type BroadcastInput, type ScreenQuality } from "../../shared/screen.js";
import { AgentsPanel } from "./AgentsPanel";
import { CameraPanel } from "./CameraPanel";
import {
  completeSetup,
  completeTour,
  dismissSetup,
  dismissTour,
  firstIncompleteSetupStep,
  isTourStepId,
  markModeTourSeen,
  restartSetup,
  restartTour,
  withSetupStep,
  withTourStep,
  type SetupChoice,
  type SetupStepId,
  type TourMode,
} from "../../shared/onboarding.js";
import { ConnectWizard } from "./connect/ConnectWizard";
import {
  fallbackMode,
  loadVisibleModes,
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
import { SetupFlow } from "./onboarding/SetupFlow";
import { setupChoiceOption } from "./onboarding/setupChoices";
import { TourOverlay, type TourOutcome } from "./onboarding/TourOverlay";
import { GENERAL_TOUR_STEPS, modeTour, modeTourTitle } from "./onboarding/tourSteps";
import { useOnboarding } from "./onboarding/useOnboarding";
import { PermissionDialog } from "./PermissionDialog";
import { RescuePanel } from "./rescue/RescuePanel";
import { SettingsDialog } from "./SettingsDialog";
import type { SettingsPageId } from "./settingsPages";
import { Sidebar } from "./Sidebar";
import { Stage, type OpenScreen, type RecordingTarget } from "./Stage";
import {
  loadStartOptions,
  resolveStartMode,
  saveStartOptions,
  type StartOptions,
} from "./startOptions";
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
import { useOrientation } from "./useOrientation";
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

function initialStartOptions(): StartOptions {
  try {
    return loadStartOptions(window.localStorage);
  } catch {
    return { startMode: "last", showWelcome: false };
  }
}

function initialMode(options: StartOptions): Mode {
  try {
    const stored = loadMode(window.localStorage);
    const visible = loadVisibleModes(window.localStorage);
    return resolveStartMode(options, visible, stored);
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

const NO_DEVICES: readonly Device[] = [];

type ActiveTour = { readonly kind: "general" } | { readonly kind: "mode"; readonly mode: TourMode };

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
  const [startOptions, setStartOptions] = useState<StartOptions>(initialStartOptions);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [mode, setMode] = useState<Mode>(() => initialMode(startOptions));
  const { progress, update: updateOnboarding } = useOnboarding();
  const [activeTour, setActiveTour] = useState<ActiveTour>();
  const [settingsPage, setSettingsPage] = useState<SettingsPageId>();
  const [connectOpen, setConnectOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [popout, setPopout] = useState<PopoutStageEvent>();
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
    try {
      saveStartOptions(window.localStorage, startOptions);
    } catch {
      // Storage can be unavailable; the setting still works for this window.
    }
  }, [startOptions]);

  useEffect(() => {
    void window.ghosthands.settingsGet().then(
      (next) => setAppSettings(next),
      () => undefined,
    );
  }, []);

  const saveAppSettings = useCallback(async (next: AppSettings): Promise<SettingsUpdateResult> => {
    try {
      const outcome = await window.ghosthands.settingsSet(next);
      if (outcome.ok) setAppSettings(outcome.settings);
      return outcome;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }, []);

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

  const completeSetupStep = useCallback(
    (step: SetupStepId) => {
      if (progress === undefined) return;
      updateOnboarding(withSetupStep(progress, step));
    },
    [progress, updateOnboarding],
  );

  const skipSetup = useCallback(() => {
    if (progress === undefined) return;
    updateOnboarding(dismissSetup(progress));
  }, [progress, updateOnboarding]);

  const finishSetup = useCallback(
    (choice: SetupChoice) => {
      if (progress === undefined) return;
      const option = setupChoiceOption(choice);
      const nextProgress = completeSetup(progress);
      updateOnboarding(nextProgress);
      setVisibleModes(normalizeVisibleModes([...visibleModes, ...option.modes]));
      changeMode(option.mode);
      if (!nextProgress.tourCompleted && !nextProgress.tourDismissed) {
        setActiveTour({ kind: "general" });
      }
    },
    [progress, updateOnboarding, visibleModes, changeMode],
  );

  const openGuide = useCallback(() => {
    setSettingsPage(undefined);
    if (progress !== undefined) updateOnboarding(restartTour(progress));
    setActiveTour({ kind: "general" });
  }, [progress, updateOnboarding]);

  const openSetupAgain = useCallback(() => {
    setSettingsPage(undefined);
    if (progress === undefined) return;
    updateOnboarding(restartSetup(progress));
  }, [progress, updateOnboarding]);

  const finishTour = useCallback(
    (current: ActiveTour | undefined, outcome: TourOutcome) => {
      if (activeTour !== undefined) setActiveTour(undefined);
      if (current === undefined || progress === undefined) return;
      if (current.kind === "general") {
        let next = progress;
        for (const id of outcome.visited) {
          if (isTourStepId(id)) next = withTourStep(next, id);
        }
        next = outcome.completed ? completeTour(next) : dismissTour(next);
        if (!outcome.completed && mode !== "use") next = markModeTourSeen(next, mode);
        updateOnboarding(next);
        return;
      }
      updateOnboarding(markModeTourSeen(progress, current.mode));
    },
    [activeTour, progress, updateOnboarding, mode],
  );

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

  const orientation = useOrientation(selected?.serial);
  const setDeviceOrientation = orientation.setOrientation;
  const applyGameOrientation = useCallback(
    (next: DeviceOrientation) => {
      void setDeviceOrientation(next);
    },
    [setDeviceOrientation],
  );
  const games = useGames(selected?.serial, mode === "games", applyGameOrientation);
  const poppedOut =
    popout?.open === true ? { serial: popout.serial, display: popout.display } : undefined;

  const toggleFullscreen = useCallback(() => {
    const next = !fullscreen;
    setFullscreen(next);
    void window.ghosthands.setStageFullscreen(next).catch(() => {
      if (next) {
        void document.documentElement.requestFullscreen?.().catch(() => undefined);
      } else {
        void document.exitFullscreen?.().catch(() => undefined);
      }
    });
  }, [fullscreen]);

  useEffect(() => window.ghosthands.onStageFullscreenChanged((value) => setFullscreen(value)), []);
  useEffect(
    () =>
      window.ghosthands.onPopoutStageChanged((event) => {
        setPopout((current) => {
          if (event.open) return event;
          if (current !== undefined && current.serial === event.serial && current.display === event.display) {
            return undefined;
          }
          return current;
        });
      }),
    [],
  );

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
  const setupOpen = progress !== undefined && !progress.setupCompleted && !progress.setupDismissed;
  const pendingModeTour: TourMode | undefined =
    progress !== undefined &&
    (progress.setupCompleted || progress.setupDismissed) &&
    settingsPage === undefined &&
    !connectOpen &&
    mode !== "use" &&
    !progress.seenModeTours.includes(mode) &&
    modeTour(mode) !== undefined
      ? mode
      : undefined;
  const activeTourView: ActiveTour | undefined =
    activeTour ?? (pendingModeTour === undefined ? undefined : { kind: "mode", mode: pendingModeTour });
  const activeTourSteps =
    activeTourView === undefined
      ? undefined
      : activeTourView.kind === "general"
        ? GENERAL_TOUR_STEPS
        : modeTour(activeTourView.mode);
  const activeTourLabel =
    activeTourView === undefined
      ? ""
      : activeTourView.kind === "general"
        ? "Guide"
        : modeTourTitle(activeTourView.mode);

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
      if (!ctrl && event.key === "F11") {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (
        event.key === "Escape" &&
        fullscreen &&
        settingsPage === undefined &&
        !connectOpen &&
        !event.defaultPrevented &&
        document.pointerLockElement === null
      ) {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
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
        setSettingsPage("general");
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
    fullscreen,
    toggleFullscreen,
  ]);

  return (
    <div
      className="shell"
      data-sidebar={layout.sidebarCollapsed ? "collapsed" : "expanded"}
      data-panel={layout.panelHidden ? "hidden" : "shown"}
      data-mode={mode}
      data-fullscreen={fullscreen ? "true" : "false"}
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
        onOpenGuide={openGuide}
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
        onOpenDevicesSettings={() => openSettings("phone")}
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
          onOpenDevicesSettings={() => openSettings("phone")}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
          onTogglePause={() => void window.ghosthands.setPaused(!paused)}
          orientation={orientation}
          poppedOut={poppedOut}
        />

        {!layout.panelHidden && (
          <aside
            className="shell-mode-panel"
            id={panelId(mode)}
            role="tabpanel"
            aria-labelledby={`mode-tab-${mode}`}
            aria-label="Mode panel"
            data-tour="mode-panel"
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
                onConfigureAgents={() => openSettings("agents")}
              />
            )}
            {mode === "camera" && (
              <CameraPanel
                devices={devices}
                result={result}
                camera={camera}
                preferredSerial={selectedDevice?.serial}
                settings={appSettings}
              />
            )}
            {mode === "games" && <GamesPanel games={games} orientation={orientation} />}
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
          now={now}
          layout={layout}
          onLayoutAction={onLayoutAction}
          startOptions={startOptions}
          onStartOptionsChange={setStartOptions}
          appSettings={appSettings}
          onSaveSettings={saveAppSettings}
          adbError={result?.ok === false ? result.error : undefined}
          onShowGuide={openGuide}
          onShowSetup={openSetupAgain}
        />
      )}

      {connectOpen && (
        <ConnectWizard
          onClose={closeConnect}
          onOpenAdbSettings={() => {
            setConnectOpen(false);
            setSettingsPage("phone");
          }}
        />
      )}

      {setupOpen && progress !== undefined && (
        <SetupFlow
          initialStep={firstIncompleteSetupStep(progress)}
          completedSteps={progress.setupSteps}
          onStepComplete={completeSetupStep}
          onSkip={skipSetup}
          onFinish={finishSetup}
        />
      )}

      {activeTourView !== undefined && activeTourSteps !== undefined && activeTourSteps.length > 0 && (
        <TourOverlay
          key={activeTourView.kind === "general" ? "general" : `mode-${activeTourView.mode}`}
          steps={activeTourSteps}
          label={activeTourLabel}
          onDone={(outcome) => finishTour(activeTourView, outcome)}
        />
      )}
    </div>);
}
