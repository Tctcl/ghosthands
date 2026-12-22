import { useState } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import type { Device } from "../../shared/devices.js";
import { displayName, isReady } from "../../shared/devices.js";
import type { DeviceLook } from "../../shared/looks.js";
import { deviceColorValue } from "../../shared/looks.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { connectionLabel } from "./DeviceRow";
import { Icon, type IconName } from "./Icons";
import { resolveDeviceLook } from "./lookUtils";
import { DeviceIconGlyph } from "./settings/DeviceIcon";

export interface DeviceScreenOption {
  readonly id: string;
  readonly serial: string;
  readonly display: string;
  readonly label: string;
  readonly kind: "main" | "virtual" | "camera-front" | "camera-back" | "switch";
  readonly icon: IconName;
  readonly room?: Room;
}

function looksLikeSwitch(device: Device): boolean {
  return /switch/i.test(device.model ?? "") || /switch/i.test(device.serial);
}

/** The screens a device can add to the canvas: main, virtual displays, cameras or the Switch screen. */
export function deviceScreens(device: Device, rooms: readonly Room[]): DeviceScreenOption[] {
  if (looksLikeSwitch(device)) {
    return [
      {
        id: `${device.serial}:switch`,
        serial: device.serial,
        display: MAIN_DISPLAY,
        label: "Switch screen",
        kind: "switch",
        icon: "gamepad",
      },
    ];
  }
  const screens: DeviceScreenOption[] = [
    {
      id: `${device.serial}:main`,
      serial: device.serial,
      display: MAIN_DISPLAY,
      label: "Main screen",
      kind: "main",
      icon: "phone",
    },
  ];
  for (const room of rooms) {
    if (room.serial !== device.serial) continue;
    const display = room.fallback ? MAIN_DISPLAY : room.display;
    screens.push({
      id: `${device.serial}:${room.id}`,
      serial: device.serial,
      display,
      label: room.fallback ? "Virtual display (main screen)" : "Virtual display",
      kind: "virtual",
      icon: "layers",
      ...(room.fallback ? {} : { room }),
    });
  }
  screens.push(
    {
      id: `${device.serial}:front-camera`,
      serial: device.serial,
      display: "front-camera",
      label: "Front camera",
      kind: "camera-front",
      icon: "camera",
    },
    {
      id: `${device.serial}:back-camera`,
      serial: device.serial,
      display: "back-camera",
      label: "Back camera",
      kind: "camera-back",
      icon: "camera",
    },
  );
  return screens;
}

/** The collapsible left sidebar: devices with their screens, and the Macros and agents section. */
export function Sidebar({
  result,
  devices,
  looks,
  lookFor,
  rooms,
  openScreens,
  selectedSerial,
  collapsed,
  onOpenWorkspace,
  onAddPanel,
  onOpenMacros,
  onOpenAgents,
  onToggleCollapse,
  onOpenConnect,
  onOpenDevicesSettings,
}: {
  readonly result: DeviceListResult | undefined;
  readonly devices: readonly Device[];
  readonly looks?: Readonly<Record<string, DeviceLook>> | undefined;
  readonly lookFor?: ((device: Device) => DeviceLook | undefined) | undefined;
  readonly rooms: readonly Room[];
  readonly openScreens: readonly { readonly serial: string; readonly display: string }[];
  readonly selectedSerial?: string | undefined;
  readonly collapsed: boolean;
  readonly onOpenWorkspace: (serial: string) => void;
  readonly onAddPanel: (screen: DeviceScreenOption) => void;
  readonly onOpenMacros: () => void;
  readonly onOpenAgents: () => void;
  readonly onToggleCollapse: () => void;
  readonly onOpenConnect: () => void;
  readonly onOpenDevicesSettings: () => void;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const lookOf = (device: Device): DeviceLook =>
    lookFor?.(device) ?? resolveDeviceLook(device, looks);

  const toggleDevice = (serial: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(serial)) next.delete(serial);
      else next.add(serial);
      return next;
    });
  };

  const isOpen = (serial: string, display: string): boolean =>
    openScreens.some((screen) => screen.serial === serial && screen.display === display);

  if (collapsed) {
    return (
      <aside className="shell-sidebar" aria-label="Devices">
        <div className="side-rail">
          <button
            type="button"
            className="icon-btn outline rail-collapse"
            aria-label="Expand sidebar"
            aria-expanded="false"
            title="Expand sidebar (Ctrl+B)"
            onClick={onToggleCollapse}
          >
            <Icon name="collapse" className="flip" />
          </button>
          <div className="rail-devices" role="group" aria-label="Devices">
            {devices.length === 0 && (
              <button
                type="button"
                className="rail-link"
                aria-label="Connect a device"
                title="Connect a device"
                onClick={onOpenConnect}
              >
                <span className="rail-icon-wrap">
                  <Icon name="plug" size="sm" />
                </span>
                <span className="rail-label">Connect</span>
              </button>
            )}
            {devices.map((device) => {
              const look = lookOf(device);
              const ready = isReady(device);
              const name = look.nickname === "" ? displayName(device) : look.nickname;
              return (
                <button
                  key={device.serial}
                  type="button"
                  className="rail-btn"
                  aria-pressed={device.serial === selectedSerial}
                  aria-label={`${name}, ${connectionLabel(device)}${ready ? ", ready" : ""}`}
                  title={`${name} · ${connectionLabel(device)}`}
                  onClick={() => onOpenWorkspace(device.serial)}
                >
                  <span className="rail-icon-wrap" style={{ color: deviceColorValue(look.color) }}>
                    <DeviceIconGlyph icon={look.icon} size="sm" />
                    <span className={`rail-state ${ready ? "" : "warn"}`} />
                  </span>
                  <span className="rail-label">{name}</span>
                </button>
              );
            })}
          </div>
          <div className="rail-section-label" aria-hidden="true">
            Macros +
            <br />
            agents
          </div>
          <div className="rail-devices" role="group" aria-label="Macros and agents">
            <button
              type="button"
              className="rail-link"
              aria-label="Macros"
              title="Macros"
              onClick={onOpenMacros}
            >
              <span className="rail-icon-wrap rail-macros">
                <Icon name="play" size="sm" />
              </span>
              <span className="rail-label">Macros</span>
            </button>
            <button
              type="button"
              className="rail-link"
              aria-label="Agents"
              title="Agents"
              onClick={onOpenAgents}
            >
              <span className="rail-icon-wrap rail-agents-icon">
                <Icon name="terminal" size="sm" />
              </span>
              <span className="rail-label">Agents</span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="shell-sidebar" aria-label="Devices and workspace">
      <div className="side-panel">
        <div className="side-head">
          <div className="side-head-title">
            <span className="label">Devices</span>
            <span className="count">{devices.length}</span>
          </div>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Collapse sidebar"
            aria-expanded="true"
            title="Collapse sidebar (Ctrl+B)"
            onClick={onToggleCollapse}
          >
            <Icon name="collapse" />
          </button>
        </div>

        {result?.ok === false ? (
          <div className="side-adb-note">
            <p className="small">adb isn't working.</p>
            <button type="button" className="btn sm" onClick={onOpenDevicesSettings}>
              Fix adb in settings
            </button>
          </div>
        ) : devices.length === 0 ? (
          <div className="side-empty">
            <p className="small muted">No devices yet. Plug in a phone with USB debugging on.</p>
            <button type="button" className="btn sm primary" onClick={onOpenConnect}>
              <Icon name="plug" size="sm" />
              Connect
            </button>
          </div>
        ) : (
          <div className="side-devices" role="group" aria-label="Devices">
            {devices.map((device) => {
              const look = lookOf(device);
              const ready = isReady(device);
              const name = look.nickname === "" ? displayName(device) : look.nickname;
              const screens = deviceScreens(device, rooms);
              const isExpanded = expanded.has(device.serial);
              return (
                <div key={device.serial} className="side-device">
                  <div className={device.serial === selectedSerial ? "side-device-row selected" : "side-device-row"}>
                    <button
                      type="button"
                      className="side-device-open"
                      aria-current={device.serial === selectedSerial ? "true" : undefined}
                      title={`${name} · ${connectionLabel(device)}`}
                      onClick={() => onOpenWorkspace(device.serial)}
                    >
                      <span className="side-device-icon" style={{ color: deviceColorValue(look.color), borderColor: deviceColorValue(look.color) }}>
                        <DeviceIconGlyph icon={look.icon} size="sm" />
                      </span>
                      <span className="side-device-copy">
                        <span className="side-device-name">{name}</span>
                        <span className="side-device-sub">{connectionLabel(device)}</span>
                      </span>
                      <span className={`dot ${ready ? "ecto" : "warn"}`} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm side-expand"
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Hide screens of ${name}` : `Show screens of ${name}`}
                      title={isExpanded ? "Hide screens" : "Show screens"}
                      onClick={() => toggleDevice(device.serial)}
                    >
                      <Icon name="chevron" size="xs" className={isExpanded ? "flip" : undefined} />
                    </button>
                  </div>
                  {isExpanded && (
                    <ul className="side-screens" aria-label={`Screens of ${name}`}>
                      {screens.map((screen) => (
                        <li key={screen.id} className="side-screen-row">
                          <span className="side-screen-copy">
                            <Icon name={screen.icon} size="xs" />
                            <span className="side-screen-label">{screen.label}</span>
                            {isOpen(screen.serial, screen.display) && (
                              <span className="side-screen-open" title="Shown on the canvas">
                                Open
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            className="side-add-panel"
                            title={`Add ${screen.label} of ${name} as a panel`}
                            onClick={() => onAddPanel(screen)}
                          >
                            Add panel
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="side-section">
          <div className="section-label">
            <span>Macros and agents</span>
          </div>
          <button type="button" className="side-link" onClick={onOpenMacros}>
            <span className="side-link-icon">
              <Icon name="play" size="sm" />
            </span>
            <span className="side-link-copy">
              <span className="side-link-title">Macros</span>
              <span className="side-link-sub">Recorded steps</span>
            </span>
          </button>
          <button type="button" className="side-link" onClick={onOpenAgents}>
            <span className="side-link-icon">
              <Icon name="terminal" size="sm" />
            </span>
            <span className="side-link-copy">
              <span className="side-link-title">Agents</span>
              <span className="side-link-sub">Permissions and tokens</span>
            </span>
          </button>
        </div>
      </div>
    </aside>
  );
}
