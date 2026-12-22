import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import mark from "./assets/mark.svg";
import type { ControlMode } from "../../shared/control";
import { CONTROL_MODE_LABELS, CONTROL_MODES } from "../../shared/control";
import type { Device } from "../../shared/devices";
import { connectionLabel } from "./DeviceRow";
import { ADVANCED_MODES, toggleVisibleMode } from "./disclosure";
import { Icon, type IconName } from "./Icons";
import { modeLabel, type Mode } from "./modes";
import { ModeSwitch } from "./ModeSwitch";
import { SETTINGS_PAGES, type SettingsPageId } from "./settingsPages";
import { UpdateBanner } from "./updates/UpdateBanner";

type OpenMenu = "modes" | "device" | "settings";

function menuItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (container === null) return [];
  return Array.from(container.querySelectorAll<HTMLButtonElement>("button[role^='menuitem']"));
}

function handleMenuKeyDown(event: KeyboardEvent<HTMLElement>, onClose: () => void): void {
  const items = menuItems(event.currentTarget);
  if (items.length === 0) return;
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      items[(current + 1 + items.length) % items.length]?.focus();
      break;
    case "ArrowUp":
      event.preventDefault();
      items[(current - 1 + items.length) % items.length]?.focus();
      break;
    case "Home":
      event.preventDefault();
      items[0]?.focus();
      break;
    case "End":
      event.preventDefault();
      items[items.length - 1]?.focus();
      break;
    case "Escape":
      event.preventDefault();
      onClose();
      break;
    case "Tab":
      onClose();
      break;
    default:
      break;
  }
}

function MenuIcon({ name }: { name: IconName }) {
  return <Icon name={name} size="sm" />;
}

export function TopBar({
  mode,
  visibleModes,
  onModeChange,
  onVisibleModesChange,
  devices,
  selectedSerial,
  onDeviceSelect,
  controlMode,
  controlDisabled,
  onControlModeChange,
  paused,
  onTogglePause,
  requestCount,
  onOpenRequests,
  onOpenConnect,
  onOpenSettings,
  onOpenGuide,
}: {
  mode: Mode;
  visibleModes: readonly Mode[];
  onModeChange: (mode: Mode) => void;
  onVisibleModesChange: (modes: readonly Mode[]) => void;
  devices: readonly Device[];
  selectedSerial: string | undefined;
  onDeviceSelect: (serial: string) => void;
  controlMode: ControlMode;
  controlDisabled: boolean;
  onControlModeChange: (mode: ControlMode) => void;
  paused: boolean;
  onTogglePause: () => void;
  requestCount: number;
  onOpenRequests: () => void;
  onOpenConnect: () => void;
  onOpenSettings: (page: SettingsPageId) => void;
  onOpenGuide: () => void;
}) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>();
  const modesButton = useRef<HTMLButtonElement>(null);
  const deviceButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const modesMenu = useRef<HTMLDivElement>(null);
  const deviceMenu = useRef<HTMLDivElement>(null);
  const settingsMenu = useRef<HTMLDivElement>(null);

  const selectedDevice = devices.find((device) => device.serial === selectedSerial) ?? devices[0];

  const closeMenu = (restoreFocus: boolean) => {
    const previous = openMenu;
    setOpenMenu(undefined);
    if (!restoreFocus) return;
    if (previous === "modes") modesButton.current?.focus();
    else if (previous === "device") deviceButton.current?.focus();
    else if (previous === "settings") settingsButton.current?.focus();
  };

  const toggleMenu = (menu: OpenMenu) => {
    if (openMenu === menu) {
      closeMenu(true);
      return;
    }
    setOpenMenu(menu);
    requestAnimationFrame(() => {
      const container =
        menu === "modes" ? modesMenu.current : menu === "device" ? deviceMenu.current : settingsMenu.current;
      menuItems(container)[0]?.focus();
    });
  };

  useEffect(() => {
    if (openMenu === undefined) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const container =
        openMenu === "modes" ? modesMenu.current : openMenu === "device" ? deviceMenu.current : settingsMenu.current;
      if (container?.contains(target) === true) return;
      if (modesButton.current?.contains(target) === true) return;
      if (deviceButton.current?.contains(target) === true) return;
      if (settingsButton.current?.contains(target) === true) return;
      setOpenMenu(undefined);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [openMenu]);

  const selectSettings = (page: SettingsPageId): void => {
    closeMenu(true);
    onOpenSettings(page);
  };

  return (
    <header className="shell-topbar" aria-label="Application bar" data-tour="top-bar">
      <div className="brand" aria-label="Ghosthands">
        <img className="brand-mark" src={mark} alt="" />
        <span className="brand-name">Ghosthands</span>
      </div>

      <ModeSwitch mode={mode} visible={visibleModes} onChange={onModeChange} />

      <div className="pop-wrap">
        <button
          ref={modesButton}
          type="button"
          className="btn sm modes-btn"
          aria-haspopup="menu"
          aria-expanded={openMenu === "modes"}
          aria-controls="modes-menu"
          title="Choose which modes show in the top bar"
          onClick={() => toggleMenu("modes")}
        >
          <Icon name="layers" size="sm" />
          Modes
        </button>
        {openMenu === "modes" && (
          <div
            id="modes-menu"
            ref={modesMenu}
            className="menu"
            role="menu"
            aria-label="Show modes"
            onKeyDown={(event) =>
              handleMenuKeyDown(event, () => {
                closeMenu(true);
              })
            }
          >
            <div className="menu-head">
              <span className="label">Show modes</span>
              <span className="label-extra">Remembered</span>
            </div>
            <button type="button" className="menu-item" role="menuitemcheckbox" aria-checked="true" disabled>
              <MenuIcon name="check" />
              Use
              <span className="menu-note">Always</span>
            </button>
            {ADVANCED_MODES.map((item) => {
              const shown = visibleModes.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  className="menu-item"
                  role="menuitemcheckbox"
                  aria-checked={shown}
                  onClick={() => onVisibleModesChange(toggleVisibleMode(visibleModes, item))}
                >
                  <MenuIcon name={shown ? "check" : "chevron"} />
                  {modeLabel(item)}
                  <span className="menu-note">{shown ? "Shown" : "Hidden"}</span>
                </button>
              );
            })}
            <p className="menu-hint">Hidden modes keep working in the background. Use is always shown.</p>
          </div>
        )}
      </div>

      <div className="top-spacer" />

      <div className="top-actions">
        <div className="pop-wrap">
          <button
            ref={deviceButton}
            type="button"
            className="device-picker"
            aria-haspopup="menu"
            aria-expanded={openMenu === "device"}
            aria-controls="device-menu"
            title="Device picker"
            onClick={() => toggleMenu("device")}
          >
            <Icon name="phone" size="sm" className="lead" />
            <span className={`dot ${selectedDevice?.state === "device" ? "ecto" : "warn"}`} />
            <span className="dev-name">{selectedDevice === undefined ? "No device" : (selectedDevice.model?.replaceAll("_", " ") ?? selectedDevice.serial)}</span>
            {selectedDevice !== undefined && <span className="dev-conn">{connectionLabel(selectedDevice)}</span>}
            <Icon name="chevron" size="xs" />
          </button>
          {openMenu === "device" && (
            <div
              id="device-menu"
              ref={deviceMenu}
              className="menu device-menu"
              role="menu"
              aria-label="Choose device"
              onKeyDown={(event) =>
                handleMenuKeyDown(event, () => {
                  closeMenu(true);
                })
              }
            >
              <div className="menu-head">
                <span className="label">Choose device</span>
                <span className="label-extra">{devices.length} connected</span>
              </div>
              {devices.length === 0 ? (
                <p className="menu-hint">No devices found yet. Plug in a phone with USB debugging on.</p>
              ) : (
                devices.map((device) => {
                  const name = device.model?.replaceAll("_", " ") ?? device.serial;
                  return (
                    <button
                      key={device.serial}
                      type="button"
                      className="menu-item dev-item"
                      role="menuitemradio"
                      aria-checked={device.serial === selectedDevice?.serial}
                      onClick={() => {
                        closeMenu(true);
                        onDeviceSelect(device.serial);
                      }}
                    >
                      <span className={`dot ${device.state === "device" ? "ecto" : "warn"}`} />
                      <span className="dev-item-name">{name}</span>
                      <span className="dev-item-conn">{connectionLabel(device)}</span>
                      <Icon name="check" size="xs" className="menu-check" />
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div
          className="control-segmented"
          role="group"
          aria-label={selectedDevice === undefined ? "Control for the selected device" : `Control for ${selectedDevice.model?.replaceAll("_", " ") ?? selectedDevice.serial}`}
          title="Who can act on the selected device. Shared holds agents while you use it."
          data-tour="control-switch"
        >
          {CONTROL_MODES.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={controlMode === item}
              disabled={controlDisabled}
              onClick={() => onControlModeChange(item)}
            >
              {CONTROL_MODE_LABELS[item]}
            </button>
          ))}
        </div>

        {requestCount > 0 && (
          <button
            type="button"
            className="request-chip"
            title="An agent is waiting for your answer. Review the request."
            onClick={onOpenRequests}
          >
            <span className="dot" />
            {requestCount} request{requestCount === 1 ? "" : "s"}
          </button>
        )}

        <UpdateBanner />

        <button
          type="button"
          className={paused ? "btn pause-btn active" : "btn pause-btn"}
          aria-pressed={paused}
          title={paused ? "Resume agents, macros and scripts (Ctrl+Alt+P)" : "Pause all agents, macros and scripts (Ctrl+Alt+P)"}
          onClick={onTogglePause}
          data-tour="pause"
        >
          <Icon name={paused ? "play" : "pause"} size="sm" />
          <span>{paused ? "Resume" : "Pause"}</span>
        </button>

        <button type="button" className="btn primary connect-btn" title="Connect a phone (Ctrl+Alt+N)" onClick={onOpenConnect}>
          <Icon name="plug" size="sm" />
          <span className="connect-label">Connect</span>
        </button>

        <button
          type="button"
          className="icon-btn outline"
          aria-label="Open the guide"
          title="Open the guide"
          onClick={onOpenGuide}
          data-tour="help"
        >
          <Icon name="info" />
        </button>

        <div className="pop-wrap">
          <button
            ref={settingsButton}
            type="button"
            className="icon-btn outline"
            aria-haspopup="menu"
            aria-expanded={openMenu === "settings"}
            aria-controls="settings-menu"
            aria-label="Settings"
            title="Settings (Ctrl+,)"
            onClick={() => toggleMenu("settings")}
            data-tour="settings"
          >
            <Icon name="sliders" />
          </button>
          {openMenu === "settings" && (
            <div
              id="settings-menu"
              ref={settingsMenu}
              className="menu settings-menu"
              role="menu"
              aria-label="Settings"
              onKeyDown={(event) =>
                handleMenuKeyDown(event, () => {
                  closeMenu(true);
                })
              }
            >
              <div className="menu-head">
                <span className="label">Settings</span>
              </div>
              {SETTINGS_PAGES.slice(0, 4).map((page) => (
                <button
                  key={page.id}
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => selectSettings(page.id)}
                >
                  <Icon name={page.icon} size="sm" />
                  {page.label}
                </button>
              ))}
              <div className="menu-sep" role="separator" />
              {SETTINGS_PAGES.slice(4).map((page) => (
                <button
                  key={page.id}
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => selectSettings(page.id)}
                >
                  <Icon name={page.icon} size="sm" />
                  {page.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
