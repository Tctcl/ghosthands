import { useEffect, useRef, useState } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import type { Device } from "../../shared/devices.js";
import { displayName, isReady } from "../../shared/devices.js";
import type { DeviceLook } from "../../shared/looks.js";
import { deviceColorValue } from "../../shared/looks.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import type { ShortcutActionId } from "../../shared/shortcuts.js";
import { SWITCH_ENABLED } from "../../shared/features.js";
import { connectionLabel } from "./DeviceRow";
import { useFloating } from "./floating";
import { Icon, type IconName } from "./Icons";
import { resolveDeviceLook } from "./lookUtils";
import { DeviceIconGlyph } from "./settings/DeviceIcon";
import type { SessionRailItem } from "./sessionRail";

export interface DeviceScreenOption {
  readonly id: string;
  readonly serial: string;
  readonly display: string;
  readonly label: string;
  readonly kind: "main" | "virtual" | "new-virtual" | "camera-front" | "camera-back" | "dual-camera" | "switch";
  readonly icon: IconName;
  readonly room?: Room;
}

function looksLikeSwitch(device: Device): boolean {
  return /switch/i.test(device.model ?? "") || /switch/i.test(device.serial);
}

/** The screens a device can put on the canvas: main, virtual screens, cameras or the Switch screen. */
export function deviceScreens(device: Device, rooms: readonly Room[]): DeviceScreenOption[] {
  const { serial } = device;
  if (SWITCH_ENABLED && looksLikeSwitch(device)) {
    return [
      { id: `${serial}:switch`, serial, display: MAIN_DISPLAY, label: "Switch screen", kind: "switch", icon: "gamepad" },
    ];
  }
  const screens: DeviceScreenOption[] = [
    { id: `${serial}:main`, serial, display: MAIN_DISPLAY, label: "Main screen", kind: "main", icon: "phone" },
  ];
  for (const room of rooms) {
    if (room.serial !== serial || room.fallback) continue;
    screens.push({
      id: `${serial}:${room.id}`,
      serial,
      display: room.display,
      label: "Virtual screen",
      kind: "virtual",
      icon: "layers",
      room,
    });
  }
  screens.push(
    { id: `${serial}:new-virtual`, serial, display: "", label: "New virtual screen", kind: "new-virtual", icon: "layers" },
    { id: `${serial}:front-camera`, serial, display: "front-camera", label: "Front camera", kind: "camera-front", icon: "camera" },
    { id: `${serial}:back-camera`, serial, display: "back-camera", label: "Back camera", kind: "camera-back", icon: "camera" },
    { id: `${serial}:dual-camera`, serial, display: "dual-camera", label: "Both cameras", kind: "dual-camera", icon: "camera" },
  );
  return screens;
}

export interface CommandScreenRow {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly icon: IconName;
  readonly keywords: readonly string[];
  readonly disabled?: boolean;
  readonly screen?: DeviceScreenOption;
}

/** Screen rows for one phone in the command bar. A phone that is not ready only gets one Offline row. */
export function commandScreensForDevice(
  device: Device,
  nickname: string,
  rooms: readonly Room[],
): CommandScreenRow[] {
  if (!isReady(device)) {
    const state = connectionLabel(device);
    return [
      {
        id: `${device.serial}:not-ready`,
        title: state,
        subtitle: nickname,
        icon: "phone",
        keywords: [nickname, device.serial, state],
        disabled: true,
      },
    ];
  }
  return deviceScreens(device, rooms).map((screen) => ({
    id: screen.id,
    title: screen.label,
    subtitle: nickname,
    icon: screen.icon,
    keywords: [nickname, device.serial, ...(screen.room === undefined ? [] : [screen.room.app])],
    screen,
  }));
}

/** What pops out when a device is clicked: its screens, one click each, then its pages. */
function DeviceFlyout({
  device,
  name,
  rooms,
  isOpen,
  onOpenScreen,
  onOpenWorkspace,
  onClose,
}: {
  readonly device: Device;
  readonly name: string;
  readonly rooms: readonly Room[];
  readonly isOpen: (screen: DeviceScreenOption) => boolean;
  readonly onOpenScreen: (screen: DeviceScreenOption) => Promise<string | undefined>;
  readonly onOpenWorkspace: (section?: string) => void;
  readonly onClose: () => void;
}) {
  const [busyId, setBusyId] = useState<string>();
  const [error, setError] = useState<string>();
  const ready = isReady(device);

  const open = async (screen: DeviceScreenOption): Promise<void> => {
    setBusyId(screen.id);
    setError(undefined);
    const problem = await onOpenScreen(screen);
    setBusyId(undefined);
    if (problem === undefined) onClose();
    else setError(problem);
  };
  const page = (section?: string) => (): void => {
    onOpenWorkspace(section);
    onClose();
  };

  return (
    <>
      <div className="flyout-head">
        <span className="flyout-name">{name}</span>
        <span className="flyout-sub">{connectionLabel(device)}</span>
      </div>
      {ready ? (
        deviceScreens(device, rooms).map((screen) => (
          <button
            key={screen.id}
            type="button"
            className="flyout-item"
            disabled={busyId !== undefined}
            title={busyId !== undefined && busyId !== screen.id ? "Starting another screen." : undefined}
            onClick={() => void open(screen)}
          >
            <Icon name={screen.icon} size="sm" />
            <span className="flyout-label">{screen.label}</span>
            {busyId === screen.id ? (
              <span className="flyout-tag">Starting</span>
            ) : (
              isOpen(screen) && <span className="flyout-tag is-open">Open</span>
            )}
          </button>
        ))
      ) : (
        <>
          <span className="flyout-item flyout-item-static" aria-disabled="true">
            <Icon name="phone" size="sm" />
            <span className="flyout-label">{connectionLabel(device)}</span>
          </span>
          <p className="flyout-note">
            {device.state === "unauthorized"
              ? "Unlock the phone and accept the USB debugging prompt."
              : "This device is not ready. Reconnect it, or open its page for help."}
          </p>
        </>
      )}
      {error !== undefined && (
        <p className="flyout-note is-error" role="alert">
          {error}
        </p>
      )}
      <div className="menu-sep" role="separator" />
      {ready && (
        <button type="button" className="flyout-item" onClick={page("files")}>
          <Icon name="copy" size="sm" />
          <span className="flyout-label">Files</span>
        </button>
      )}
      <button type="button" className="flyout-item" onClick={page()}>
        <Icon name="sliders" size="sm" />
        <span className="flyout-label">Device page</span>
      </button>
    </>
  );
}

/** A tooltip with its shortcut, when it has one. */
export function withKeys(text: string, keys: string): string {
  return keys === "" ? text : `${text} (${keys})`;
}

/** The left rail: click a device and its screens pop out next to it. Tools and pages sit below in two groups. */
export function Sidebar({
  result,
  devices,
  looks,
  rooms,
  sessions = [],
  isScreenOpen,
  selectedSerial,
  onOpenWorkspace,
  onOpenScreen,
  onOpenSession,
  currentPage,
  macrosOpen,
  macroRecording = false,
  activityOpen,
  helperCount,
  helpersWaiting,
  onToggleActivity,
  agentOpen,
  agentState,
  keysFor,
  onToggleMacros,
  onToggleAgent,
  onOpenSettings,
  onOpenConnect,
  onOpenDevicesSettings,
}: {
  readonly result: DeviceListResult | undefined;
  readonly devices: readonly Device[];
  readonly looks?: Readonly<Record<string, DeviceLook>> | undefined;
  readonly rooms: readonly Room[];
  /** Open browsers and apps, shown like phones in the same rail. */
  readonly sessions?: readonly SessionRailItem[] | undefined;
  readonly isScreenOpen: (screen: DeviceScreenOption) => boolean;
  readonly selectedSerial?: string | undefined;
  readonly onOpenWorkspace: (serial: string, section?: string) => void;
  /** Puts a screen on the canvas. Resolves to an error message when it could not start. */
  readonly onOpenScreen: (screen: DeviceScreenOption) => Promise<string | undefined>;
  /** Shows an open browser's or app's panel in the canvas. */
  readonly onOpenSession?: ((item: SessionRailItem) => void) | undefined;
  readonly currentPage: string;
  readonly macrosOpen: boolean;
  /** True while a macro records; shows a red mark on the Macros button. */
  readonly macroRecording?: boolean | undefined;
  readonly activityOpen: boolean;
  /** Helpers at work, shown on the button while the activity list is hidden. */
  readonly helperCount: number;
  /** Helpers agents wrote that wait for the user's OK. */
  readonly helpersWaiting: number;
  readonly onToggleActivity: () => void;
  readonly agentOpen: boolean;
  /** The sidebar's agent is working, or waits for an answer. Shown even while its sidebar is closed. */
  readonly agentState: "idle" | "working" | "waiting";
  readonly keysFor: (id: ShortcutActionId) => string;
  readonly onToggleMacros: () => void;
  readonly onToggleAgent: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenConnect: () => void;
  readonly onOpenDevicesSettings: () => void;
}) {
  const [openSerial, setOpenSerial] = useState<string>();
  const railRef = useRef<HTMLElement>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const openDevice = devices.find((device) => device.serial === openSerial);
  const isOpen = openDevice !== undefined;
  useFloating(openDevice?.serial ?? false, anchorRef, flyoutRef, "right");

  useEffect(() => {
    if (!isOpen) return;
    flyoutRef.current?.querySelector("button")?.focus();
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && railRef.current?.contains(event.target) !== true) setOpenSerial(undefined);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpenSerial(undefined);
      anchorRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, openSerial]);

  const nameOf = (device: Device): string => {
    const look = resolveDeviceLook(device, looks);
    return look.nickname === "" ? displayName(device) : look.nickname;
  };

  return (
    <aside className="shell-sidebar" aria-label="Devices" ref={railRef}>
      <div className="side-rail">
        <div className="rail-devices" role="group" aria-label="Devices">
          {devices.map((device) => {
            const look = resolveDeviceLook(device, looks);
            const name = nameOf(device);
            const ready = isReady(device);
            const expanded = device.serial === openSerial;
            return (
              <button
                key={device.serial}
                ref={expanded ? anchorRef : undefined}
                type="button"
                className={device.serial === selectedSerial ? "rail-btn is-current" : "rail-btn"}
                aria-haspopup="dialog"
                aria-expanded={expanded}
                aria-label={`${name}, ${connectionLabel(device)}${ready ? ", ready" : ""}`}
                title={`${name} · ${connectionLabel(device)}`}
                onClick={() => setOpenSerial(expanded ? undefined : device.serial)}
              >
                <span className="rail-icon-wrap" style={{ color: deviceColorValue(look.color) }}>
                  <DeviceIconGlyph icon={look.icon} />
                  <span className={ready ? "rail-state" : "rail-state warn"} />
                </span>
                <span className="rail-label" data-long={name.length > 10 ? "true" : undefined}>
                  {name}
                </span>
              </button>
            );
          })}
          {sessions.map((item) => (
            <button
              key={item.deviceKey}
              type="button"
              className={item.deviceKey === selectedSerial ? "rail-btn is-current" : "rail-btn"}
              aria-label={item.ariaLabel}
              title={item.title}
              data-kind={item.kind}
              onClick={() => onOpenSession?.(item)}
            >
              <span className="rail-icon-wrap">
                <Icon name={item.icon} />
                <span className={item.state === "ready" ? "rail-state" : "rail-state warn"} />
              </span>
              <span className="rail-label" data-long={item.name.length > 10 ? "true" : undefined}>
                {item.name}
              </span>
            </button>
          ))}
          {result?.ok === false ? (
            <button type="button" className="rail-btn" title="adb isn't working. Open its settings." onClick={onOpenDevicesSettings}>
              <span className="rail-icon-wrap">
                <Icon name="info" />
              </span>
              <span className="rail-label">Fix adb</span>
            </button>
          ) : (
            devices.length === 0 && (
              <button type="button" className="rail-btn" title="Connect a device" onClick={onOpenConnect}>
                <span className="rail-icon-wrap">
                  <Icon name="plug" />
                </span>
                <span className="rail-label">Connect</span>
              </button>
            )
          )}
        </div>
        <div className="rail-groups">
          <div className="rail-tray" role="group" aria-label="Panels">
            <button
              type="button"
              className="rail-btn rail-switch"
              data-side="right"
              aria-pressed={macrosOpen}
              title={withKeys(macrosOpen ? "Hide macros" : "Show macros", keysFor("macros"))}
              onClick={onToggleMacros}
            >
              <span className="rail-icon-wrap">
                <Icon name="macro" />
                {macroRecording && <span className="rail-rec" aria-hidden="true" />}
              </span>
              <span className="rail-label">Macros</span>
              {macroRecording && <span className="sr-only">Recording</span>}
            </button>
            <button
              type="button"
              className="rail-btn rail-switch"
              data-side="bottom"
              aria-pressed={activityOpen}
              title={activityOpen ? "Hide the activity list" : "Show the activity list"}
              onClick={onToggleActivity}
            >
              <span className="rail-icon-wrap">
                <Icon name="timeline" />
                {!activityOpen && helperCount > 0 && (
                  <span className="rail-count" aria-label={helperCount === 1 ? "1 helper running" : `${helperCount} helpers running`}>
                    {helperCount}
                  </span>
                )}
              </span>
              <span className="rail-label">Activity</span>
            </button>
            <button
              type="button"
              className="rail-btn rail-switch"
              data-side="right"
              aria-pressed={agentOpen}
              aria-label={agentState === "idle" ? "Agent" : `Agent, ${agentState === "working" ? "working" : "waiting for your answer"}`}
              title={withKeys(
                agentState === "working"
                  ? `${agentOpen ? "Hide agent" : "Show agent"}. The agent is working.`
                  : agentState === "waiting"
                    ? `${agentOpen ? "Hide agent" : "Show agent"}. The agent is waiting for your answer.`
                    : agentOpen
                      ? "Hide agent"
                      : "Show agent",
                keysFor("agent-sidebar"),
              )}
              onClick={onToggleAgent}
            >
              <span className="rail-icon-wrap">
                <Icon name="chat" />
                {agentState !== "idle" && <span className={agentState === "working" ? "rail-state" : "rail-state warn"} />}
              </span>
              <span className="rail-label">{agentState === "working" ? "Busy" : "Agent"}</span>
            </button>
          </div>
          <div className="rail-devices rail-pages" role="group" aria-label="Pages">
            <button
              type="button"
              className="rail-btn rail-page"
              aria-current={currentPage === "settings" ? "page" : undefined}
              title={withKeys("Open settings", keysFor("settings"))}
              onClick={onOpenSettings}
            >
              <span className="rail-icon-wrap">
                <Icon name="sliders" />
                {helpersWaiting > 0 && (
                  <span className="rail-count" aria-label={helpersWaiting === 1 ? "1 helper waits for your OK" : `${helpersWaiting} helpers wait for your OK`}>
                    {helpersWaiting}
                  </span>
                )}
              </span>
              <span className="rail-label">Settings</span>
            </button>
          </div>
        </div>
      </div>
      {openDevice !== undefined && (
        <div
          key={openDevice.serial}
          ref={flyoutRef}
          popover="manual"
          className="menu device-flyout"
          role="dialog"
          aria-label={`Screens and pages of ${nameOf(openDevice)}`}
        >
          <DeviceFlyout
            device={openDevice}
            name={nameOf(openDevice)}
            rooms={rooms}
            isOpen={isScreenOpen}
            onOpenScreen={onOpenScreen}
            onOpenWorkspace={(section) => onOpenWorkspace(openDevice.serial, section)}
            onClose={() => setOpenSerial(undefined)}
          />
        </div>
      )}
    </aside>
  );
}
