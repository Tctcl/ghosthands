import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import type { SettingsUpdateResult } from "../../shared/api.js";
import { DEFAULT_APP_SETTINGS, type AppSettings } from "../../shared/settings.js";
import type { Device } from "../../shared/devices.js";
import { displayName, isReady } from "../../shared/devices.js";
import { defaultDeviceLook } from "../../shared/looks.js";
import { AndroidKey, MAIN_DISPLAY, type BroadcastInput } from "../../shared/screen.js";
import { bindingFor, bindingText, type CustomShortcut, type ShortcutActionId } from "../../shared/shortcuts.js";
import {
  completeSetup,
  dismissSetup,
  firstIncompleteSetupStep,
  restartSetup,
  withSetupStep,
  type SetupChoice,
  type SetupStepId,
} from "../../shared/onboarding.js";
import { ActivityTimeline } from "./ActivityTimeline";
import { useHelpers } from "./helpers/HelperCards";
import { buildCommandCatalog, type CommandQuickInput } from "./command/catalog";
import { CommandBar } from "./command/CommandBar";
import { ConnectDialog } from "./connect/ConnectDialog";
import type { ConnectTabId } from "./connect/tabs";
import { ErrorBoundary } from "./diagnostics/ErrorBoundary";
import { openProblemReport } from "./diagnostics/report";
import { cameraSettingsFor, loadCameraPrefs } from "./cameraPrefs";
import { captureScreenshot } from "./capture";
import { connectionLabel } from "./DeviceRow";
import { Icon } from "./Icons";
import {
  layoutReducer,
  loadLayout,
  saveLayout,
  storedTheme,
  type LayoutAction,
  type LayoutState,
} from "./layout";
import { lookIcon, onePerPhone, resolveDeviceLook } from "./lookUtils";
import { MainArea } from "./MainArea";
import { SetupFlow, type SetupFlowProps } from "./onboarding/SetupFlow";
import { useOnboarding } from "./onboarding/useOnboarding";
import { WHATS_NEW } from "../../shared/whats-new.js";
import { WhatsNewDialog } from "./updates/WhatsNew";
import { useAppNames } from "./useAppNames";
import { PermissionDialog } from "./PermissionDialog";
import { SharingDialog } from "./usage/SharingDialog";
import { useUsageEvents } from "./usage/useUsageEvents";
import { QuestionDock } from "./questions/QuestionDock";
import { useQuestions } from "./questions/useQuestions";
import { Sidebar, commandScreensForDevice, type DeviceScreenOption } from "./Sidebar";
import { mergeTimeline, userActivityEntry } from "./timeline";
import { TopBar } from "./TopBar";
import { useAgents } from "./useAgents";
import { useControl } from "./useControl";
import { useMacros } from "./useMacros";
import { useDevices } from "./useDevices";
import { useDualCamera } from "./useDualCamera";
import { AgentPermissionPrompt } from "./agentchat/AgentPermissionPrompt";
import { AgentSidebar, type AskRequest } from "./agentchat/AgentSidebar";
import { isActiveStatus } from "./agentchat/task";
import { useAcpSession } from "./agentchat/useAcpSession";
import { useAcpPermissions } from "./agentchat/useAcpPermissions";
import { useDetectedAgents } from "./agentchat/useDetectedAgents";
import { AudioRoutingView } from "./audio/AudioRoutingView";
import {
  cameraScreenRef,
  displayForScreenRef,
  facingForScreenRef,
  displayScreenRef,
  dualCameraScreenRef,
  switchScreenRef,
  type ScreenRef,
} from "./canvas/screens";
import { loadRooms, roomNameProblem, saveRooms } from "./canvas/rooms";
import { browserStorage, forgetRoom, useCanvasRoom } from "./canvas/useCanvasRoom";
import { broadcastProblem, phoneScreens, screensInGroup } from "./canvas/many";
import { useGridQuality } from "./canvas/useGridQuality";
import { MacrosSidebar } from "./macros/MacrosSidebar";
import type { MacroPanelTarget } from "./macros/model";
import { useMacroRecording } from "./macros/useMacroRecording";
import { screenKind } from "./deviceKind";
import { canonicalScope } from "../../shared/scope.js";
import { FlowsPage } from "./flows";
import { RescuePage } from "./rescue/RescuePage";
import type { CameraFacing } from "../../shared/camera.js";
import { cameraPanelSteps, useAgentUses } from "./media/agentUse";
import { combinedCamera, useCombinedCamera } from "./media/combined";
import { cameraSource, screenSource } from "../../shared/media.js";
import { CombinedPanel } from "./tools/CombinedPanel";
import { GamesPanel } from "./tools/GamesPanel";
import { ManyPhones } from "./tools/ManyPhones";
import { useGames } from "./useGames";
import { useShortcuts } from "./shortcuts/useShortcuts";
import { SettingsPage } from "./settings/SettingsPage";
import { useDeviceLooks } from "./settings/useDeviceLooks";
import { SETTINGS_PAGES, type SettingsPageId } from "./settingsPages";
import { DeviceWorkspace } from "./workspace/DeviceWorkspace";
import { isWorkspaceSection } from "./workspace/model";
import { useSessionPanels } from "./surfaces/useSessionPanels";
import { useSessionRail } from "./useSessionRail";
import type { SessionRailItem } from "./sessionRail";
import { INITIAL_VIEW, canvasHostState, routeReducer } from "./views/routing";

/** The current time, refreshed every 15 seconds, for presence badges. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function prefersLight(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches;
}

function initialLayout(): LayoutState {
  try {
    const parsed = loadLayout(window.localStorage);
    return { ...parsed, theme: storedTheme(window.localStorage, prefersLight()) };
  } catch {
    return { ...loadLayout({ getItem: () => null, setItem: () => undefined }), theme: prefersLight() ? "light" : "dark" };
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const NO_DEVICES: readonly Device[] = [];

/** The canvas screen behind one entry in a device's menu. A new virtual screen has none yet. */
function screenRefFor(option: DeviceScreenOption, name: string): ScreenRef | undefined {
  switch (option.kind) {
    case "main":
      return displayScreenRef(option.serial, MAIN_DISPLAY, name);
    case "virtual":
      return displayScreenRef(option.serial, option.display, name, "virtual display");
    case "camera-front":
      return cameraScreenRef(option.serial, "front", name);
    case "camera-back":
      return cameraScreenRef(option.serial, "back", name);
    case "dual-camera":
      return undefined;
    case "switch":
      return switchScreenRef(option.serial, name);
    case "new-virtual":
      return undefined;
  }
}

/** Starts a camera the user picked, unless it is already live. Returns what went wrong, if anything. */
async function startCamera(
  serial: string,
  facing: "front" | "back",
  audio: AppSettings["audio"],
): Promise<string | undefined> {
  const state = await window.ghosthands.cameraState(serial);
  if (state.running && state.cameraFacing === facing && state.audioOnly !== true) return undefined;
  const prefs = loadCameraPrefs(browserStorage());
  const result = await window.ghosthands.startCamera(cameraSettingsFor(serial, facing, prefs, audio));
  return result.ok ? undefined : result.error;
}

function toSettingsPage(section: string): SettingsPageId {
  return SETTINGS_PAGES.find((page) => page.id === section)?.id ?? "general";
}

function SetupWithAgents(props: Omit<SetupFlowProps, "detectedAgents">) {
  const { agents } = useDetectedAgents();
  return <SetupFlow {...props} detectedAgents={agents} />;
}

export function App() {
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : NO_DEVICES;
  const dualCamera = useDualCamera();
  const startDualCamera = dualCamera.start;
  const [layout, setLayout] = useState<LayoutState>(initialLayout);
  const [route, dispatchRoute] = useReducer(routeReducer, INITIAL_VIEW);
  useUsageEvents(route);
  const [rooms, setRooms] = useState(() => loadRooms(browserStorage()));
  const [chosenRoom, setRoomName] = useState<string>();
  const roomName = chosenRoom ?? rooms[0] ?? "Studio";
  const { progress, update: updateOnboarding } = useOnboarding();
  const showNews = progress !== undefined && (progress.setupCompleted || progress.setupDismissed) && progress.seenNews !== WHATS_NEW.id;
  const appNames = useAppNames();
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectTab, setConnectTab] = useState<ConnectTabId>();
  const [commandOpen, setCommandOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [userActivity, setUserActivity] = useState<readonly ActivityEntry[]>([]);

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const audioDefaults = appSettings.audio;

  const room = useCanvasRoom(roomName);
  useSessionPanels(room);
  const sessionRail = useSessionRail();
  const roomRef = useRef(room);
  const devicesRef = useRef(devices);
  // The activity list still names a browser or app by what it showed last after it is closed.
  const lastNames = useRef(new Map<string, string>());
  useEffect(() => {
    roomRef.current = room;
    devicesRef.current = devices;
    for (const item of sessionRail) lastNames.current.set(item.deviceKey, item.name);
  });
  const deviceLooks = useDeviceLooks();
  const looks = deviceLooks.looks;
  const refreshLooks = deviceLooks.refresh;
  const panels = room.panels;
  const visibleDevices = useMemo(
    () => onePerPhone(devices, looks, (serial) => panels.some((panel) => panel.screen.deviceKey === serial)),
    [devices, looks, panels],
  );
  const serialKey = devices.map((device) => `${device.serial}:${device.state}`).join(" ");
  useEffect(() => {
    void refreshLooks();
  }, [serialKey, refreshLooks]);
  // A phone that comes back over another connection takes over the panels it had.
  useEffect(() => {
    for (const device of visibleDevices) {
      const phone = looks[device.serial]?.hardwareId;
      if (phone === undefined || !isReady(device)) continue;
      const isOldConnection = (key: string): boolean =>
        (key === phone || looks[key]?.hardwareId === phone) &&
        !devices.some((other) => other.serial === key && isReady(other));
      roomRef.current.followConnection(isOldConnection, device.serial);
    }
  }, [visibleDevices, devices, looks, roomName]);

  const panelFor = (serial: string, display: string) =>
    roomRef.current.panels.find(
      (panel) => panel.screen.deviceKey === serial && displayForScreenRef(panel.screen) === display,
    );

  // An agent with permission needs a screen: put it on the canvas without moving the user off their page.
  const openScreen = useCallback((serial: string, display: string = MAIN_DISPLAY) => {
    const device = devicesRef.current.find((item) => item.serial === serial);
    const name = device === undefined ? serial : displayName(device);
    roomRef.current.addPanel(displayScreenRef(serial, display, name));
    dispatchRoute({ type: "open-canvas", fromAgent: true });
  }, []);
  // Opens what the sidebar or command bar asked for. The main process puts a new virtual screen on
  // the canvas itself, through openScreen, once it exists.
  const openDeviceScreen = useCallback(async (option: DeviceScreenOption): Promise<string | undefined> => {
    dispatchRoute({ type: "open-canvas" });
    const device = devicesRef.current.find((item) => item.serial === option.serial);
    const name = device === undefined ? option.serial : displayName(device);
    const ref = screenRefFor(option, name);
    if (option.kind === "dual-camera") {
      for (const facing of ["front", "back"] as const) {
        const dualRef = dualCameraScreenRef(option.serial, facing, name);
        if (!roomRef.current.panels.some((panel) => panel.screen.id === dualRef.id)) roomRef.current.addPanel(dualRef);
      }
      return startDualCamera(option.serial);
    }
    if (ref !== undefined) roomRef.current.addPanel(ref);
    try {
      if (option.kind === "new-virtual") {
        const started = await window.ghosthands.startVirtualDisplay({ serial: option.serial });
        return started.ok ? undefined : started.error;
      }
      if (option.kind === "camera-front") return await startCamera(option.serial, "front", audioDefaults);
      if (option.kind === "camera-back") return await startCamera(option.serial, "back", audioDefaults);
      return undefined;
    } catch (error) {
      return errorText(error);
    }
  }, [startDualCamera, audioDefaults]);
  const openSessionPanel = useCallback((item: SessionRailItem) => {
    dispatchRoute({ type: "open-canvas" });
    const existing = roomRef.current.panels.find((panel) => panel.screen.id === item.screenId);
    if (existing === undefined) {
      roomRef.current.addPanel(item.screen);
    } else {
      roomRef.current.select(existing.id);
    }
  }, []);
  const closeScreen = useCallback((serial: string, display: string) => {
    const panel = panelFor(serial, display);
    if (panel !== undefined) roomRef.current.removePanel(panel.id);
  }, []);
  const selectForAgent = useCallback((serial: string, display: string) => {
    const panel = panelFor(serial, display);
    if (panel !== undefined) roomRef.current.select(panel.id);
  }, []);

  const agents = useAgents(openScreen, closeScreen, selectForAgent);
  const { cards: helperCards, waiting: helpersWaiting } = useHelpers();
  const questions = useQuestions();
  const control = useControl();
  const macros = useMacros();
  const macroRecording = useMacroRecording();
  const paused = agents.state?.paused === true;
  const now = useNow();

  const selectedPanel = room.panels.find((panel) => panel.id === room.selectedId) ?? room.panels[0];
  const selectedDisplay = selectedPanel === undefined ? undefined : displayForScreenRef(selectedPanel.screen);
  const selectedSerialOnCanvas = selectedPanel?.screen.deviceKey;
  const selectedPanelId = selectedPanel?.id;
  const selectedScreen = useMemo(
    () =>
      selectedSerialOnCanvas === undefined || selectedPanelId === undefined || selectedDisplay === undefined
        ? undefined
        : { serial: selectedSerialOnCanvas, display: selectedDisplay, panelId: selectedPanelId },
    [selectedSerialOnCanvas, selectedDisplay, selectedPanelId],
  );
  const selectedDevice =
    devices.find((device) => device.serial === selectedPanel?.screen.deviceKey) ?? devices[0];
  const controlSerial = selectedScreen?.serial ?? selectedDevice?.serial;
  const controlDevice = controlSerial === undefined ? undefined : control.deviceFor(controlSerial);
  const controlMode = controlDevice?.mode ?? "shared";
  const deviceName = selectedDevice === undefined ? "No device" : displayName(selectedDevice);
  const selectedLook = selectedDevice === undefined ? undefined : resolveDeviceLook(selectedDevice, looks);
  const deviceLabel = selectedLook?.nickname ?? deviceName;
  const selectedSession =
    selectedPanel === undefined
      ? undefined
      : sessionRail.find((item) => item.deviceKey === selectedPanel.screen.deviceKey);
  const selectedTarget: MacroPanelTarget | undefined =
    selectedPanel === undefined
      ? selectedDevice === undefined
        ? undefined
        : { kind: "phone", name: deviceLabel }
      : (() => {
          const screenDeviceKind = screenKind(selectedPanel.screen);
          const kind = screenDeviceKind === "app" ? "desktop" : screenDeviceKind;
          const phoneName =
            selectedDevice?.serial === selectedPanel.screen.deviceKey ? deviceLabel : selectedPanel.screen.title;
          const name = kind === "phone" ? phoneName : (selectedSession?.name ?? selectedPanel.screen.title);
          const fallbackScope =
            kind === "desktop"
              ? canonicalScope(`desktop:${selectedPanel.screen.title}`)
              : kind === "browser"
                ? canonicalScope(`web:${selectedPanel.screen.title}`)
                : undefined;
          const scope = selectedSession?.scope ?? fallbackScope;
          return { kind, name, ...(scope === undefined ? {} : { scope }) };
        })();
  const selectedPanelDeviceKey = selectedPanel?.screen.deviceKey ?? selectedDevice?.serial;
  const selectedPanelDisplay =
    selectedPanel === undefined ? MAIN_DISPLAY : displayForScreenRef(selectedPanel.screen);

  const layoutSaved = useRef(false);
  useEffect(() => {
    if (!layoutSaved.current) {
      layoutSaved.current = true;
      return;
    }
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

  const onboardingChecked = useRef(false);
  useEffect(() => {
    if (progress === undefined || onboardingChecked.current) return;
    onboardingChecked.current = true;
    if (!progress.setupCompleted && !progress.setupDismissed) dispatchRoute({ type: "open-setup" });
  }, [progress]);

  const openSettings = useCallback((section?: string) => {
    dispatchRoute({ type: "open-settings", ...(section === undefined ? {} : { section }) });
  }, []);

  const openDeviceWorkspace = useCallback(
    (serial: string, section?: string) => {
      const device = devices.find((item) => item.serial === serial);
      const next = section ?? (device !== undefined && isReady(device) ? "overview" : "rescue");
      dispatchRoute({ type: "open-workspace", deviceKey: serial, section: next });
    },
    [devices],
  );

  const openFlows = useCallback(() => dispatchRoute({ type: "open-flows" }), []);
  const openAudio = useCallback((filter = "all") => dispatchRoute({ type: "open-audio", filter }), []);
  const openAgentSettings = useCallback(() => dispatchRoute({ type: "open-settings", section: "agents" }), []);

  const addRoom = useCallback(
    (name: string): string | undefined => {
      const problem = roomNameProblem(rooms, name);
      if (problem !== undefined) return problem;
      const next = [...rooms, name.trim()];
      saveRooms(browserStorage(), next);
      setRooms(next);
      setRoomName(name.trim());
      return undefined;
    },
    [rooms],
  );
  const deleteRoom = useCallback(
    (name: string): void => {
      const next = rooms.filter((item) => item !== name);
      if (next.length === 0) return;
      saveRooms(browserStorage(), next);
      setRooms(next);
      if (roomName === name) setRoomName(next[0]);
      forgetRoom(name);
    },
    [rooms, roomName],
  );

  // The agent sidebar. Closing it only hides it, so its session lives here.
  const chat = useAcpSession();
  const [agentOpen, setAgentOpen] = useState(false);
  const [ask, setAsk] = useState<AskRequest>();
  const agentInput = useRef<HTMLTextAreaElement>(null);
  // Game controls, many phones, the combined camera and macros use the same place as the agent chat, one at a time.
  const [openedTool, setTool] = useState<"games" | "many" | "combined" | "macros">();
  const openAgent = useCallback(() => {
    setTool(undefined);
    setAgentOpen(true);
    requestAnimationFrame(() => agentInput.current?.focus());
  }, []);
  const toggleAgent = useCallback(() => {
    if (agentOpen) setAgentOpen(false);
    else openAgent();
  }, [agentOpen, openAgent]);
  const openTool = useCallback((next: "games" | "many" | "combined" | "macros") => {
    setAgentOpen(false);
    setTool(next);
    dispatchRoute({ type: "open-canvas" });
  }, []);
  const closeTool = useCallback(() => setTool(undefined), []);
  const activeTool = route.kind === "canvas" ? openedTool : undefined;
  const openMacros = useCallback(() => openTool("macros"), [openTool]);
  const toggleMacros = useCallback(() => {
    if (activeTool === "macros") closeTool();
    else openTool("macros");
  }, [activeTool, closeTool, openTool]);
  // The Macros panel keeps its own list, so pick up its changes wherever macros are offered next.
  const refreshMacros = macros.refresh;
  const macrosOffered = commandOpen || activeTool === "many" || activeTool === "macros" || route.kind === "rescue";
  useEffect(() => {
    if (macrosOffered) refreshMacros();
  }, [macrosOffered, refreshMacros]);

  const combined = useCombinedCamera();
  const agentUses = useAgentUses(agents.state?.soundUses);
  const agentCamerasRef = useRef<ReadonlyMap<string, CameraFacing>>(new Map());
  // A camera an agent starts gets a panel, like a screen it asks for: the user sees what it films.
  useEffect(() => {
    const steps = cameraPanelSteps(agentUses, agentCamerasRef.current, roomRef.current.panels);
    agentCamerasRef.current = new Map(
      agentUses.flatMap((use): [string, CameraFacing][] => (use.camera === undefined ? [] : [[use.serial, use.camera]])),
    );
    for (const step of steps) {
      const device = devicesRef.current.find((item) => item.serial === step.serial);
      const ref = cameraScreenRef(step.serial, step.facing, device === undefined ? step.serial : displayName(device));
      if (step.kind === "turn") roomRef.current.setPanelScreen(step.panelId, ref);
      else roomRef.current.addPanel(ref);
    }
    if (steps.length > 0) dispatchRoute({ type: "open-canvas", fromAgent: true });
  }, [agentUses]);
  const gameSerial = selectedScreen?.display === MAIN_DISPLAY ? selectedScreen.serial : undefined;
  const games = useGames(gameSerial, activeTool === "games", (orientation) => {
    if (gameSerial !== undefined) void window.ghosthands.setOrientation({ serial: gameSerial, orientation }).catch(() => undefined);
  });

  const [pickedScreens, setPickedScreens] = useState<ReadonlySet<string>>(new Set());
  const [broadcastOn, setBroadcastOn] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState<string>();
  const openPhones = useMemo(() => phoneScreens(panels), [panels]);
  const pickedPhones = openPhones.filter((screen) => pickedScreens.has(screen.id));
  const missingPhones = visibleDevices.filter(
    (device) =>
      isReady(device) &&
      !openPhones.some((screen) => screen.serial === device.serial && screen.display === MAIN_DISPLAY),
  );
  const broadcasting = activeTool === "many" && broadcastOn && pickedPhones.length > 0;
  useGridQuality(openPhones, activeTool === "many");
  const phoneName = (serial: string): string => {
    const device = devices.find((item) => item.serial === serial);
    return device === undefined ? serial : resolveDeviceLook(device, looks).nickname;
  };
  const combinedChoices = room.panels.flatMap(({ screen }) => {
    const name = phoneName(screen.deviceKey);
    const facing = facingForScreenRef(screen);
    if (facing !== undefined) return [{ source: cameraSource(screen.deviceKey, facing), label: `${name}, ${facing} camera` }];
    const display = displayForScreenRef(screen);
    if (display === undefined) return [];
    return [{ source: screenSource(screen.deviceKey, display), label: display === MAIN_DISPLAY ? `${name}, screen` : `${name}, ${screen.subtitle}` }];
  });
  const pickScreens = (ids: Iterable<string>): void => {
    const next = new Set(ids);
    setPickedScreens(next);
    // Ticking a phone later must not start sending to it on its own.
    if (next.size === 0) setBroadcastOn(false);
  };
  const broadcast = (input: BroadcastInput): void => {
    void window.ghosthands
      .broadcastInput(pickedPhones.map(({ serial, display }) => ({ serial, display })), input)
      .then(
        (outcome) => setBroadcastMessage(broadcastProblem(outcome, phoneName)),
        (error: unknown) => setBroadcastMessage(errorText(error)),
      );
  };
  const toggleMany = (): void => {
    setBroadcastOn(false);
    if (activeTool === "many") closeTool();
    else openTool("many");
  };
  const openRescue = useCallback(() => {
    setConnectOpen(false);
    dispatchRoute({ type: "open-rescue" });
  }, []);
  const clearAsk = useCallback(() => setAsk(undefined), []);
  const openConnect = useCallback(() => {
    setConnectTab(undefined);
    setConnectOpen(true);
  }, []);
  const openConnectTab = useCallback((tab: ConnectTabId) => {
    setConnectTab(tab);
    setConnectOpen(true);
  }, []);
  const openSetupAgain = useCallback(() => {
    if (progress !== undefined) updateOnboarding(restartSetup(progress));
    dispatchRoute({ type: "open-setup" });
  }, [progress, updateOnboarding]);

  const addUserAction = useCallback(
    (summary: string, tool = "user", ok = true) => {
      const serial = selectedScreen?.serial ?? selectedDevice?.serial;
      if (serial === undefined) return;
      const device = devices.find((item) => item.serial === serial);
      const entry = userActivityEntry({
        time: new Date().toISOString(),
        serial,
        display: selectedScreen?.display ?? MAIN_DISPLAY,
        deviceName: device === undefined ? serial : resolveDeviceLook(device, looks).nickname,
        summary,
        tool,
        ok,
      });
      setUserActivity((list) => [entry, ...list].slice(0, 80));
    },
    [selectedScreen, selectedDevice, devices, looks],
  );

  const noteUserInput = useCallback(
    (serial: string) => {
      control.noteUserInput(serial);
    },
    [control],
  );

  const quickSerial = selectedScreen?.serial;
  const quickDisplay = selectedScreen?.display ?? MAIN_DISPLAY;

  const pressKey = useCallback(
    (keycode: number, label: string) => {
      if (quickSerial === undefined) return;
      window.ghosthands.sendInput(quickSerial, { kind: "key", keycode, ctrl: false }, quickDisplay);
      noteUserInput(quickSerial);
      addUserAction(`pressed ${label}`, "key");
    },
    [quickSerial, quickDisplay, noteUserInput, addUserAction],
  );

  const takeScreenshot = useCallback(() => {
    if (quickSerial === undefined) return;
    void captureScreenshot(quickSerial, quickDisplay).then(
      ({ data }) => {
        const buffer = new ArrayBuffer(data.byteLength);
        new Uint8Array(buffer).set(data);
        const blob = new Blob([buffer], { type: "image/jpeg" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        link.download = `ghosthands-${deviceLabel.replace(/[^A-Za-z0-9._-]+/g, "-")}-${stamp}.jpg`;
        link.click();
        URL.revokeObjectURL(url);
        addUserAction("took a screenshot", "screenshot");
      },
      (error: unknown) => {
        addUserAction(`could not take a screenshot: ${errorText(error)}`, "screenshot", false);
      },
    );
  }, [quickSerial, quickDisplay, deviceLabel, addUserAction]);

  const typeText = useCallback(
    (text: string) => {
      if (quickSerial === undefined) return;
      const value = text.trim();
      if (value === "") return;
      window.ghosthands.sendInput(quickSerial, { kind: "text", text: value }, quickDisplay);
      noteUserInput(quickSerial);
      const count = [...value].length;
      addUserAction(`typed ${count} character${count === 1 ? "" : "s"}`, "type_text");
    },
    [quickSerial, quickDisplay, noteUserInput, addUserAction],
  );

  const sendClipboard = useCallback(
    (action: "paste" | "copy" | "cut") => {
      if (quickSerial === undefined) return;
      window.ghosthands.sendInput(quickSerial, { kind: "clipboard", action }, quickDisplay);
      noteUserInput(quickSerial);
      const summary =
        action === "paste"
          ? "pasted text from this PC"
          : action === "copy"
            ? "copied the phone selection"
            : "cut the phone selection";
      addUserAction(summary, "clipboard");
    },
    [quickSerial, quickDisplay, noteUserInput, addUserAction],
  );

  const unlockDevice = useCallback(() => {
    const serial = selectedScreen?.serial;
    if (serial === undefined) return;
    void window.ghosthands.unlockDevice(serial).then(
      (outcome) => {
        if (!outcome.ok) {
          addUserAction(outcome.error, "unlock", false);
          return;
        }
        addUserAction(
          outcome.unlocked ? "unlocked with saved PIN" : outcome.message,
          "unlock",
          outcome.unlocked,
        );
      },
      (error: unknown) => addUserAction(errorText(error), "unlock", false),
    );
  }, [selectedScreen, addUserAction]);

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
  const completeSetupStep = useCallback(
    (step: SetupStepId) => {
      if (progress === undefined) return;
      updateOnboarding(withSetupStep(progress, step));
    },
    [progress, updateOnboarding],
  );

  const skipSetup = useCallback(() => {
    if (progress !== undefined) updateOnboarding(dismissSetup(progress));
    dispatchRoute({ type: "open-canvas" });
  }, [progress, updateOnboarding]);

  const finishSetup = useCallback(
    (choice: SetupChoice) => {
      if (progress !== undefined) updateOnboarding(completeSetup(progress));
      if (choice === "agents") dispatchRoute({ type: "open-settings", section: "agents" });
      else if (choice === "automate") openMacros();
      else if (choice === "camera") dispatchRoute({ type: "open-audio", filter: "all" });
      else dispatchRoute({ type: "open-canvas" });
    },
    [progress, updateOnboarding, openMacros],
  );

  const acp = useAcpPermissions();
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
    } catch (cause) {
      return { ok: false, error: errorText(cause) };
    }
  }, []);
  const isScreenOpen = (option: DeviceScreenOption): boolean => {
    if (option.kind === "dual-camera") {
      const front = dualCameraScreenRef(option.serial, "front", "");
      const back = dualCameraScreenRef(option.serial, "back", "");
      return room.panels.some((panel) => panel.screen.id === front.id) && room.panels.some((panel) => panel.screen.id === back.id);
    }
    const id = screenRefFor(option, "")?.id;
    return id !== undefined && room.panels.some((panel) => panel.screen.id === id);
  };

  const togglePause = useCallback(() => {
    void window.ghosthands.setPaused(!paused);
  }, [paused]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key === "Escape" &&
        fullscreen &&
        !connectOpen &&
        !commandOpen &&
        !event.defaultPrevented &&
        document.pointerLockElement === null
      ) {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (event.key === "Escape" && route.kind === "canvas" && !connectOpen && !commandOpen) {
        const phone = document.querySelector<HTMLElement>(".phone");
        if (phone !== null && phone.contains(document.activeElement)) phone.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    route.kind,
    connectOpen,
    commandOpen,
    fullscreen,
    toggleFullscreen,
  ]);

  const macroSerial =
    controlSerial !== undefined && devices.some((device) => device.serial === controlSerial && isReady(device))
      ? controlSerial
      : visibleDevices.find((device) => isReady(device))?.serial;

  const runShortcut = (id: ShortcutActionId): void => {
    switch (id) {
      case "command-bar":
        setCommandOpen((open) => !open);
        return;
      case "agent-sidebar":
        toggleAgent();
        return;
      case "pause":
        togglePause();
        return;
      case "take-over":
        if (controlSerial !== undefined) control.setMode(controlSerial, controlMode === "you" ? "shared" : "you");
        return;
      case "macros":
        openMacros();
        return;
      case "connect":
        openConnectTab("phone");
        return;
      case "settings":
        openSettings("general");
        return;
      case "fullscreen":
        toggleFullscreen();
        return;
      case "phone-back":
        pressKey(AndroidKey.back, "Back");
        return;
      case "phone-home":
        pressKey(AndroidKey.home, "Home");
        return;
      case "phone-recents":
        pressKey(AndroidKey.appSwitch, "Recents");
        return;
      case "phone-wake":
        pressKey(AndroidKey.wakeUp, "Wake");
        return;
      case "phone-unlock":
        unlockDevice();
        return;
      case "phone-volume-up":
        pressKey(AndroidKey.volumeUp, "Volume up");
        return;
      case "phone-volume-down":
        pressKey(AndroidKey.volumeDown, "Volume down");
        return;
      case "phone-screenshot":
        takeScreenshot();
        return;
    }
  };

  const runCustomShortcut = ({ run }: CustomShortcut): void => {
    if (run.kind === "text") {
      typeText(run.text);
    } else if (run.kind === "ask") {
      openAgent();
      setAsk((current) => ({ id: (current?.id ?? Date.now()) + 1, text: run.text }));
    } else if (macroSerial === undefined) {
      addUserAction("could not run a macro: connect a phone first", "macro", false);
    } else {
      void macros.run(macroSerial, run.macroId).then(
        (outcome) => {
          if (!outcome.ok) addUserAction(`could not run a macro: ${outcome.message}`, "macro", false);
        },
        (error: unknown) => addUserAction(`could not run a macro: ${errorText(error)}`, "macro", false),
      );
    }
  };
  useShortcuts(appSettings.shortcuts, runShortcut, runCustomShortcut);
  const keysFor = (id: ShortcutActionId): string => bindingText(bindingFor(appSettings.shortcuts, id));

  const showingSetup = route.kind === "setup";
  const canvasHost = canvasHostState(route);
  const workspaceDevice = route.kind === "workspace" ? devices.find((device) => device.serial === route.deviceKey) : undefined;
  const workspaceLook = route.kind === "workspace"
    ? workspaceDevice === undefined
      ? defaultDeviceLook(route.deviceKey, undefined, "android")
      : resolveDeviceLook(workspaceDevice, looks)
    : undefined;
  const timelineEntries = mergeTimeline(agents.activity, userActivity, 120);
  const pendingPrompt = agents.prompts[0];

  const quickActions: readonly CommandQuickInput[] =
    quickSerial === undefined
      ? []
      : [
          { id: "back", title: "Back", group: "panel", icon: "back", registryActionId: "key", extraKeywords: ["back button"], run: () => pressKey(AndroidKey.back, "Back") },
          { id: "home", title: "Home", group: "panel", icon: "home", registryActionId: "key", extraKeywords: ["home button"], run: () => pressKey(AndroidKey.home, "Home") },
          { id: "recents", title: "Recents", group: "panel", icon: "recents", registryActionId: "key", extraKeywords: ["app switcher", "recent apps"], run: () => pressKey(AndroidKey.appSwitch, "Recents") },
          { id: "wake", title: "Wake screen", group: "panel", icon: "wake", registryActionId: "key", extraKeywords: ["wake", "power button"], run: () => pressKey(AndroidKey.wakeUp, "Wake") },
          { id: "volume-up", title: "Volume up", group: "panel", icon: "volume", registryActionId: "key", extraKeywords: ["volume"], run: () => pressKey(AndroidKey.volumeUp, "Volume up") },
          { id: "volume-down", title: "Volume down", group: "panel", icon: "volume", registryActionId: "key", extraKeywords: ["volume"], run: () => pressKey(AndroidKey.volumeDown, "Volume down") },
          { id: "screenshot", title: "Take a screenshot", group: "panel", icon: "camera", registryActionId: "screenshot", run: takeScreenshot },
          {
            id: "type-text",
            title: `Type text on ${deviceLabel}`,
            group: "panel",
            icon: "keyboard",
            registryActionId: "type_text",
            run: () => undefined,
            prompt: {
              label: `Type text on ${deviceLabel}`,
              placeholder: "Text to type on the phone",
              submit: typeText,
            },
          },
          { id: "paste", title: "Paste from PC", group: "panel", icon: "clipboard", registryActionId: "set_clipboard", extraKeywords: ["clipboard", "paste"], run: () => sendClipboard("paste") },
          { id: "copy", title: "Copy selection", group: "panel", icon: "copy", registryActionId: "get_clipboard", extraKeywords: ["clipboard", "copy"], run: () => sendClipboard("copy") },
          { id: "cut", title: "Cut selection", group: "panel", icon: "copy", registryActionId: "get_clipboard", extraKeywords: ["clipboard", "cut"], run: () => sendClipboard("cut") },
          { id: "unlock", title: "Unlock with saved PIN", group: "panel", icon: "key", registryActionId: "unlock", run: unlockDevice },
          ...(selectedScreen === undefined
            ? []
            : [
                {
                  id: "close-panel",
                  title: "Close panel",
                  group: "panel" as const,
                  icon: "x" as const,
                  registryActionId: "stop_screen",
                  extraKeywords: ["close screen", "stop screen"],
                  run: () => room.removePanel(selectedScreen.panelId),
                },
              ]),
        ];

  const commandItems = commandOpen
    ? buildCommandCatalog({
        quick: quickActions,
        devices: visibleDevices.map((device) => {
          const look = resolveDeviceLook(device, looks);
          return {
            serial: device.serial,
            name: look.nickname,
            subtitle: `Device workspace · ${connectionLabel(device)}`,
            look,
            keywords: [device.serial, device.model ?? "", connectionLabel(device)],
            onOpen: () => openDeviceWorkspace(device.serial),
          };
        }),
        sessions: sessionRail.map((item) => ({
          id: item.deviceKey,
          title: item.name,
          subtitle: item.subtitle === "" ? item.title : item.subtitle,
          icon: item.icon,
          keywords: [item.kind, item.subtitle, item.title],
          run: () => openSessionPanel(item),
        })),
        screens: visibleDevices.flatMap((device) => {
          const look = resolveDeviceLook(device, looks);
          return commandScreensForDevice(device, look.nickname, agents.rooms).map((row) => ({
            id: row.id,
            title: row.title,
            subtitle: row.subtitle,
            icon: row.icon,
            keywords: row.keywords,
            ...(row.disabled === true ? { disabled: true } : {}),
            onAdd: () => {
              if (row.screen !== undefined) void openDeviceScreen(row.screen);
            },
          }));
        }),
        macros: macros.macros.map((macro) => {
          return {
            id: macro.id,
            name: macro.name,
            subtitle: macroSerial === undefined ? "Connect a phone to run" : "Run on the selected phone",
            disabled: macroSerial === undefined,
            run: () => {
              if (macroSerial === undefined) return;
              void macros.run(macroSerial, macro.id).catch(() => undefined);
            },
          };
        }),
        onOpenSettings: openSettings,
        onOpenAudio: () => openAudio("all"),
        onOpenMacros: openMacros,
        onOpenFlows: openFlows,
        onOpenAgent: openAgent,
        onOpenSetup: openSetupAgain,
        onOpenConnect: () => openConnectTab("phone"),
        onOpenConnectBrowser: () => openConnectTab("browser"),
        onOpenConnectComputer: () => openConnectTab("computer"),
        onOpenGames: () => openTool("games"),
        onOpenCombined: () => openTool("combined"),
        onOpenMany: () => {
          if (activeTool !== "many") toggleMany();
        },
        onOpenRescue: openRescue,
        onOpenReport: () => openProblemReport(),
      })
    : [];

  return (
    <>
      {showingSetup && (
        <ErrorBoundary scope="page" label="setup">
          <SetupWithAgents
            initialStep={progress === undefined ? "welcome" : firstIncompleteSetupStep(progress)}
            completedSteps={progress?.setupSteps ?? []}
            onStepComplete={completeSetupStep}
            onSkip={skipSetup}
            onFinish={finishSetup}
            appSettings={appSettings}
            onSaveSettings={saveAppSettings}
          />
        </ErrorBoundary>
      )}
      <div
        className="shell"
        hidden={showingSetup}
        data-view={route.kind}
        data-fullscreen={fullscreen ? "true" : "false"}
      >
      <ErrorBoundary scope="panel" label="top bar">
        <TopBar
          view={route}
          workspaceLabel={workspaceLook?.nickname}
          workspaceIcon={workspaceLook === undefined ? "phone" : lookIcon(workspaceLook.icon)}
          roomName={roomName}
          rooms={rooms}
          onRoomChange={setRoomName}
          onAddRoom={addRoom}
          onDeleteRoom={deleteRoom}
          keysFor={keysFor}
          onBack={() => dispatchRoute({ type: "back" })}
          onOpenCommandBar={() => setCommandOpen(true)}
          onOpenAudio={() => openAudio("all")}
          onOpenConnect={openConnect}
          onTogglePause={togglePause}
          paused={paused}
          requestCount={agents.prompts.length + acp.permissions.length + questions.questions.length}
          onOpenRequests={() => {
            // Device permissions are asked in a dialog off the canvas; the sidebar's agent asks in its chat.
            if (agents.prompts.length > 0) openAgentSettings();
            else if (acp.permissions.length > 0) openAgent();
          }}
          controlMode={controlMode}
          controlDisabled={controlSerial === undefined}
          onControlModeChange={(next) => {
            if (controlSerial !== undefined) control.setMode(controlSerial, next);
          }}
          yoloAgents={(agents.state?.connected ?? []).filter((agent) => agent.level === "yolo").map((agent) => agent.nickname)}
          onOpenLevels={openAgentSettings}
          agentUses={agentUses}
          onStopAgentUse={(serial) => void window.ghosthands.stopCamera(serial).catch(() => undefined)}
          combinedOn={combined.status !== "off"}
          onOpenCombined={() => openTool("combined")}
          readOnly={controlSerial !== undefined && agents.state?.readOnlyPhones.includes(controlSerial) === true}
          givenTo={controlSerial === undefined ? undefined : agents.state?.givenPhones?.find((phone) => phone.serials.includes(controlSerial))?.agent}
          onTakeBack={() => {
            if (controlSerial !== undefined) void window.ghosthands.givePhone(controlSerial, null).catch(() => undefined);
          }}
          onReadOnlyChange={(next) => {
            if (controlSerial !== undefined) void window.ghosthands.setPhoneReadOnly(controlSerial, next).catch(() => undefined);
          }}
          theme={layout.theme}
          onToggleTheme={() => onLayoutAction({ type: "set-theme", theme: layout.theme === "dark" ? "light" : "dark" })}
        />
      </ErrorBoundary>

      <ErrorBoundary scope="panel" label="sidebar">
        <Sidebar
          result={result}
          devices={visibleDevices}
          looks={looks}
          rooms={agents.rooms}
          sessions={sessionRail}
          isScreenOpen={isScreenOpen}
          selectedSerial={controlSerial}
          onOpenWorkspace={openDeviceWorkspace}
          onOpenScreen={openDeviceScreen}
          onOpenSession={openSessionPanel}
          onToggleMacros={toggleMacros}
          macrosOpen={activeTool === "macros"}
          macroRecording={macroRecording.state.recording}
          currentPage={route.kind}
          activityOpen={layout.activityView !== "hidden"}
          helperCount={helperCards.length}
          helpersWaiting={helpersWaiting}
          onToggleActivity={() => {
            if (layout.activityView === "hidden") {
              onLayoutAction({ type: "set-activity", view: "full" });
              if (route.kind !== "canvas") dispatchRoute({ type: "open-canvas" });
            } else {
              onLayoutAction({ type: "set-activity", view: "hidden" });
            }
          }}
          agentOpen={agentOpen}
          agentState={
            acp.permissions.length > 0
              ? "waiting"
              : chat.session !== undefined && isActiveStatus(chat.session.status)
                ? "working"
                : "idle"
          }
          keysFor={keysFor}
          onToggleAgent={toggleAgent}
          onOpenSettings={() => openSettings(helpersWaiting > 0 ? "apps" : undefined)}
          onOpenConnect={() => openConnectTab("phone")}
          onOpenDevicesSettings={() => openSettings("devices")}
        />
      </ErrorBoundary>

      <main className="shell-main">
        {/* Kept mounted and hidden on other pages so screen sessions stay alive. */}
        <ErrorBoundary scope="panel" label="canvas">
          <MainArea
            roomId={roomName}
            agents={agents}
            looks={looks}
            dualCamera={dualCamera}
            audioDefaults={audioDefaults}
            game={
              activeTool === "games" && gameSerial !== undefined && selectedScreen !== undefined && games.active !== undefined
                ? {
                    panelId: selectedScreen.panelId,
                    controls: {
                      profile: games.active,
                      editing: games.editing,
                      selectedControlId: games.selectedControlId,
                      onSelectControl: games.selectControl,
                      onUpdateControl: games.updateControl,
                    },
                  }
                : undefined
            }
            many={
              activeTool === "many"
                ? {
                    picked: pickedScreens,
                    onToggle: (id) =>
                      pickScreens(
                        pickedScreens.has(id) ? [...pickedScreens].filter((item) => item !== id) : [...pickedScreens, id],
                      ),
                    onBroadcast: broadcasting ? broadcast : undefined,
                  }
                : undefined
            }
            canOpenMany={openPhones.length > 1 || visibleDevices.filter(isReady).length > 1}
            onOpenGames={(panelId) => {
              room.select(panelId);
              openTool("games");
            }}
            onCombine={(source) => {
              if (!combined.sources.includes(source)) combinedCamera.toggleSource(source);
              openTool("combined");
            }}
            onToggleMany={toggleMany}
            hidden={canvasHost.hidden}
            inert={canvasHost.inert}
            active={canvasHost.active}
            onOpenAudio={(deviceKey) => openAudio(deviceKey ?? "all")}
            onOpenWorkspace={(deviceKey) => openDeviceWorkspace(deviceKey)}
            onOpenConnect={() => openConnectTab("phone")}
          />
        </ErrorBoundary>
        {route.kind === "workspace" && (
          <ErrorBoundary scope="page" label="device workspace">
            <DeviceWorkspace
              key={route.deviceKey}
              deviceKey={route.deviceKey}
              givenName={workspaceLook?.nickname}
              {...(isWorkspaceSection(route.section) ? { section: route.section } : {})}
              onSection={(section) => dispatchRoute({ type: "open-workspace", deviceKey: route.deviceKey, section })}
              onBack={() => dispatchRoute({ type: "back" })}
              onOpenRescue={openRescue}
            />
          </ErrorBoundary>
        )}
        {route.kind === "audio" && (
          <ErrorBoundary scope="page" label="audio routing">
            <AudioRoutingView
              looks={looks}
              {...(route.filter === "all" ? {} : { filterDeviceKey: route.filter })}
              onBack={() => dispatchRoute({ type: "back" })}
            />
          </ErrorBoundary>
        )}
        {route.kind === "flows" && (
          <ErrorBoundary scope="page" label="flow runs">
            <FlowsPage
              onBack={() => dispatchRoute({ type: "back" })}
              recordingRuns={appSettings.flowRuns.record}
            />
          </ErrorBoundary>
        )}
        {route.kind === "rescue" && (
          <ErrorBoundary scope="page" label="rescue">
            <div className="rescue-page">
              <RescuePage devices={visibleDevices} result={result} macros={macros} onUserInput={noteUserInput} />
            </div>
          </ErrorBoundary>
        )}
        {route.kind === "settings" && (
          <ErrorBoundary scope="page" label="settings">
            <SettingsPage
              section={toSettingsPage(route.section)}
              onSection={openSettings}
              agents={agents}
              looks={deviceLooks}
              now={now}
              layout={layout}
              onLayoutAction={onLayoutAction}
              appSettings={appSettings}
              onSaveSettings={saveAppSettings}
              macros={macros.macros}
              adbError={result?.ok === false ? result.error : undefined}
              onShowSetup={openSetupAgain}
              onOpenFlows={openFlows}
            />
          </ErrorBoundary>
        )}
      </main>

      {activeTool === "games" && (
        <ErrorBoundary scope="panel" label="game controls">
          <GamesPanel
            games={games}
            phoneName={gameSerial === undefined ? undefined : phoneName(gameSerial)}
            onClose={closeTool}
          />
        </ErrorBoundary>
      )}
      {activeTool === "combined" && (
        <ErrorBoundary scope="panel" label="combined camera">
          <CombinedPanel choices={combinedChoices} onClose={closeTool} />
        </ErrorBoundary>
      )}
      {activeTool === "many" && (
        <ErrorBoundary scope="panel" label="many phones">
          <ManyPhones
            picked={pickedPhones}
            screenCount={openPhones.length}
            missingPhones={missingPhones.length}
            onShowAll={() => {
              for (const device of missingPhones) {
                room.addPanel(displayScreenRef(device.serial, MAIN_DISPLAY, displayName(device)));
              }
            }}
            onPickGroup={(group) => pickScreens(screensInGroup(openPhones, devices, group).map((screen) => screen.id))}
            onPickNone={() => pickScreens([])}
            macros={macros}
            onOpenMacros={openMacros}
            broadcasting={broadcasting}
            onBroadcastChange={(on) => {
              setBroadcastMessage(undefined);
              setBroadcastOn(on);
            }}
            broadcastMessage={broadcastMessage}
            nameFor={phoneName}
            onClose={toggleMany}
          />
        </ErrorBoundary>
      )}
      {activeTool === "macros" && (
        <ErrorBoundary scope="panel" label="macros">
          <MacrosSidebar
            macros={macros}
            devices={visibleDevices}
            looks={looks}
            sessions={sessionRail}
            selectedTarget={selectedTarget}
            selectedDeviceKey={selectedPanelDeviceKey}
            selectedDisplay={selectedPanelDisplay}
            recording={macroRecording}
            onClose={closeTool}
          />
        </ErrorBoundary>
      )}

      <ErrorBoundary scope="panel" label="agent chat">
        <AgentSidebar
          hidden={!agentOpen}
          chat={chat}
          permissions={acp}
          chosenAgent={appSettings.chatAgent}
          ask={ask}
          onAskTaken={clearAsk}
          pauseKeys={keysFor("pause")}
          inputRef={agentInput}
          onOpenSettings={openAgentSettings}
          onClose={() => setAgentOpen(false)}
        />
      </ErrorBoundary>

      {route.kind === "canvas" && (
        <ErrorBoundary scope="panel" label="activity">
          <ActivityTimeline
            activity={timelineEntries}
            helpers={helperCards}
            appNames={appNames}
            view={layout.activityView}
            onView={(view) => onLayoutAction({ type: "set-activity", view })}
            lookFor={(serial, fallbackName) => {
              const device = devices.find((item) => item.serial === serial);
              return device === undefined
                ? defaultDeviceLook(serial, fallbackName, "android")
                : resolveDeviceLook(device, looks);
            }}
            labelFor={(serial) => sessionRail.find((item) => item.deviceKey === serial)?.name ?? lastNames.current.get(serial)}
          />
        </ErrorBoundary>
      )}

      {commandOpen && (
        <ErrorBoundary scope="panel" label="command bar">
          <CommandBar
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            items={commandItems}
            contextLabel={deviceLabel}
          />
        </ErrorBoundary>
      )}

      {acp.permissions.length > 0 && !(agentOpen && !fullscreen) && (
        <div className="acp-prompts">
          {acp.permissions.map((request) => (
            <AgentPermissionPrompt key={request.requestId} request={request} onRespond={acp.respondPermission} />
          ))}
        </div>
      )}

      {route.kind !== "canvas" && pendingPrompt !== undefined && (
        <PermissionDialog prompt={pendingPrompt} onAnswer={(answer) => agents.answer(pendingPrompt.id, answer)} />
      )}

      {progress !== undefined && (
        <SharingDialog setupDone={progress.setupCompleted || progress.setupDismissed}>
          {showNews && <WhatsNewDialog onClose={() => updateOnboarding({ ...progress, seenNews: WHATS_NEW.id })} />}
        </SharingDialog>
      )}

      {connectOpen && (
        <ErrorBoundary scope="panel" label="connect">
          <ConnectDialog
            onClose={() => setConnectOpen(false)}
            initialTab={connectTab}
            onOpenRescue={openRescue}
            onOpenAdbSettings={() => {
              setConnectOpen(false);
              dispatchRoute({ type: "open-settings", section: "devices" });
            }}
            appSettings={appSettings}
            onSaveSettings={saveAppSettings}
          />
        </ErrorBoundary>
      )}

      {route.kind === "canvas" && fullscreen && (
        <div className="fs-bar">
          {layout.activityView === "hidden" && (
            <button type="button" className="fs-exit" onClick={() => onLayoutAction({ type: "set-activity", view: "full" })}>
              <Icon name="timeline" size="sm" />
              Show activity
            </button>
          )}
          <button type="button" className="fs-exit" onClick={toggleFullscreen}>
            <Icon name="x" size="sm" />
            Exit fullscreen
          </button>
        </div>
      )}
      </div>

      <ErrorBoundary scope="panel" label="agent questions">
        <QuestionDock questions={questions.questions} onAnswer={questions.answer} />
      </ErrorBoundary>
    </>
  );
}
