import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import mark from "./assets/mark.svg";
import type { ControlMode } from "../../shared/control";
import { CONTROL_MODE_LABELS, CONTROL_MODES } from "../../shared/control";
import type { IconName } from "./Icons";
import type { ShortcutActionId } from "../../shared/shortcuts.js";
import { MAX_ROOM_NAME } from "./canvas/rooms";
import { withKeys } from "./Sidebar";
import type { AgentUse } from "./media/agentUse";
import { Icon } from "./Icons";
import { UpdateBanner } from "./updates/UpdateBanner";
import {
  settingsSectionLabel,
  workspaceSectionLabel,
  type AppView,
} from "./views/routing";

type OpenMenu = "room" | "control";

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

const CONTROL_NOTES: Readonly<Record<ControlMode, string>> = {
  you: "Agents wait until you release",
  shared: "You and allowed agents can act",
  agents: "Agents act; your input still wins",
};

function Breadcrumb({
  view,
  workspaceLabel,
  workspaceIcon,
}: {
  readonly view: AppView;
  readonly workspaceLabel: string | undefined;
  readonly workspaceIcon: IconName;
}) {
  let icon: IconName = "phone";
  let crumbs: readonly string[];
  switch (view.kind) {
    case "canvas":
      return null;
    case "workspace":
      icon = workspaceIcon;
      crumbs = [workspaceLabel ?? view.deviceKey, workspaceSectionLabel(view.section)];
      break;
    case "audio":
      icon = "volume";
      crumbs = ["Audio routing"];
      break;
    case "macros":
      icon = "macro";
      crumbs = ["Macros"];
      break;
    case "flows":
      icon = "code";
      crumbs = ["Flow runs"];
      break;
    case "rescue":
      icon = "plug";
      crumbs = ["Broken screen or touch"];
      break;
    case "settings":
      icon = "sliders";
      crumbs = ["Settings", settingsSectionLabel(view.section)];
      break;
    case "setup":
      icon = "plug";
      crumbs = ["Set up Ghosthands"];
      break;
  }
  return (
    <div className="top-crumbs" aria-label="Breadcrumb">
      <Icon name={icon} size="sm" />
      <span className="top-crumb-path">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <span key={`${crumb}-${index}`} className="top-crumb-part">
              {index > 0 && <span className="top-crumb-sep" aria-hidden="true">/</span>}
              <span className={last ? "top-crumb current" : "top-crumb"} aria-current={last ? "page" : undefined}>
                {crumb}
              </span>
            </span>
          );
        })}
      </span>
    </div>
  );
}

/** The shell top bar: brand, room picker or sub-page breadcrumb, command search and global controls. */
export function TopBar({
  view,
  workspaceLabel,
  workspaceIcon = "phone",
  roomName,
  rooms,
  onRoomChange,
  onAddRoom,
  onDeleteRoom,
  keysFor,
  onBack,
  onOpenCommandBar,
  onOpenAudio,
  onOpenConnect,
  onTogglePause,
  paused,
  requestCount,
  onOpenRequests,
  controlMode,
  controlDisabled,
  onControlModeChange,
  readOnly,
  givenTo,
  onTakeBack,
  onReadOnlyChange,
  yoloAgents,
  onOpenLevels,
  agentUses,
  onStopAgentUse,
  combinedOn,
  onOpenCombined,
  theme,
  onToggleTheme,
}: {
  readonly view: AppView;
  readonly workspaceLabel?: string | undefined;
  readonly workspaceIcon?: IconName | undefined;
  readonly roomName: string;
  readonly rooms: readonly string[];
  readonly onRoomChange: (room: string) => void;
  /** Adds a room and opens it. Returns why it could not. */
  readonly onAddRoom: (name: string) => string | undefined;
  readonly onDeleteRoom: (name: string) => void;
  readonly keysFor: (id: ShortcutActionId) => string;
  readonly onBack: () => void;
  readonly onOpenCommandBar: () => void;
  readonly onOpenAudio: () => void;
  readonly onOpenConnect: () => void;
  readonly onTogglePause: () => void;
  readonly paused: boolean;
  readonly requestCount: number;
  readonly onOpenRequests: () => void;
  readonly controlMode: ControlMode;
  readonly controlDisabled: boolean;
  readonly onControlModeChange: (mode: ControlMode) => void;
  /** Agents and scripts can look at the selected phone, but not touch it. */
  readonly readOnly: boolean;
  /** The agent this phone was given to. */
  readonly givenTo: string | undefined;
  readonly onTakeBack: () => void;
  readonly onReadOnlyChange: (readOnly: boolean) => void;
  /** Connected agents that never ask. */
  readonly yoloAgents: readonly string[];
  readonly onOpenLevels: () => void;
  /** Cameras and microphones agents use right now. */
  readonly agentUses: readonly AgentUse[];
  readonly onStopAgentUse: (serial: string) => void;
  /** The combined camera is sending its picture. */
  readonly combinedOn: boolean;
  readonly onOpenCombined: () => void;
  readonly theme: "dark" | "light";
  readonly onToggleTheme: () => void;
}) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>();
  const roomButton = useRef<HTMLButtonElement>(null);
  const controlButton = useRef<HTMLButtonElement>(null);
  const roomMenu = useRef<HTMLDivElement>(null);
  const controlMenu = useRef<HTMLDivElement>(null);
  const subPage = view.kind !== "canvas";
  const searchKeys = keysFor("command-bar");
  const searchLabel = withKeys("Search or run a command", searchKeys);
  const [newRoom, setNewRoom] = useState<string>();
  const [roomProblem, setRoomProblem] = useState<string>();
  const [deletingRoom, setDeletingRoom] = useState<string>();

  const addRoom = (): void => {
    const problem = onAddRoom(newRoom ?? "");
    setRoomProblem(problem);
    if (problem === undefined) closeMenu(true);
  };

  const closeMenu = (restoreFocus: boolean): void => {
    const previous = openMenu;
    setOpenMenu(undefined);
    if (!restoreFocus) return;
    if (previous === "room") roomButton.current?.focus();
    else if (previous === "control") controlButton.current?.focus();
  };

  const toggleMenu = (menu: OpenMenu): void => {
    if (openMenu === menu) {
      closeMenu(true);
      return;
    }
    setOpenMenu(menu);
    setNewRoom(undefined);
    setRoomProblem(undefined);
    setDeletingRoom(undefined);
    requestAnimationFrame(() => {
      const container = menu === "room" ? roomMenu.current : controlMenu.current;
      menuItems(container)[0]?.focus();
    });
  };

  useEffect(() => {
    if (openMenu === undefined) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const container = openMenu === "room" ? roomMenu.current : controlMenu.current;
      if (container?.contains(target) === true) return;
      if (roomButton.current?.contains(target) === true) return;
      if (controlButton.current?.contains(target) === true) return;
      setOpenMenu(undefined);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [openMenu]);

  return (
    <header className="shell-topbar" aria-label="Application bar" data-tour="top-bar">
      <div className="brand" aria-label="Ghosthands">
        <img className="brand-mark" src={mark} alt="" />
        <span className="brand-name">Ghosthands</span>
      </div>

      {subPage ? (
        <>
          <button type="button" className="btn sm top-back" onClick={onBack}>
            <Icon name="back" size="sm" />
            <span>Back to canvas</span>
          </button>
          <Breadcrumb view={view} workspaceLabel={workspaceLabel} workspaceIcon={workspaceIcon} />
        </>
      ) : (
        <>
          <div className="pop-wrap">
            <button
              ref={roomButton}
              type="button"
              className="room-picker"
              aria-haspopup="menu"
              aria-expanded={openMenu === "room"}
              aria-controls="room-menu"
              title="Room: layouts are saved for each room"
              onClick={() => toggleMenu("room")}
            >
              <Icon name="layers" size="sm" />
              <span>{roomName}</span>
              <Icon name="chevron" size="xs" />
            </button>
            {openMenu === "room" && (
              <div
                id="room-menu"
                ref={roomMenu}
                className="menu room-menu"
                role="menu"
                aria-label="Rooms"
                onKeyDown={(event) => handleMenuKeyDown(event, () => closeMenu(true))}
              >
                <div className="menu-head">
                  <span className="label">Rooms</span>
                </div>
                {rooms.map((room) => (
                  <div key={room} className="room-row" role="none">
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitemradio"
                      aria-checked={room === roomName}
                      onClick={() => {
                        onRoomChange(room);
                        closeMenu(true);
                      }}
                    >
                      <Icon name="layers" size="sm" />
                      {room}
                      {room === roomName && <Icon name="check" size="xs" className="menu-check" />}
                    </button>
                    {rooms.length > 1 &&
                      (deletingRoom === room ? (
                        <button type="button" className="btn sm" onClick={() => onDeleteRoom(room)}>
                          Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Delete room ${room}`}
                          title="Delete room and its layout"
                          onClick={() => setDeletingRoom(room)}
                        >
                          <Icon name="x" size="xs" />
                        </button>
                      ))}
                  </div>
                ))}
                {newRoom === undefined ? (
                  <button type="button" className="menu-item" role="menuitem" onClick={() => setNewRoom("")}>
                    <Icon name="plus" size="sm" />
                    New room
                  </button>
                ) : (
                  <form
                    className="room-new"
                    onSubmit={(event) => {
                      event.preventDefault();
                      addRoom();
                    }}
                  >
                    <input
                      className="input"
                      type="text"
                      maxLength={MAX_ROOM_NAME}
                      aria-label="Room name"
                      placeholder="Room name"
                      autoFocus
                      value={newRoom}
                      onChange={(event) => {
                        setNewRoom(event.target.value);
                        setRoomProblem(undefined);
                      }}
                      onKeyDown={(event) => {
                        // Home and End move in the name, not in the menu.
                        if (event.key !== "Escape") event.stopPropagation();
                      }}
                    />
                    <button type="submit" className="btn sm primary">
                      Add
                    </button>
                  </form>
                )}
                <p className={roomProblem === undefined ? "menu-hint" : "menu-hint is-error"} role="status">
                  {roomProblem ?? "Each room keeps its own screens and layout."}
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            className="top-search"
            aria-label={searchLabel}
            title={searchLabel}
            onClick={onOpenCommandBar}
          >
            <Icon name="search" size="sm" />
            <span className="top-search-text">Search or run a command</span>
            {searchKeys !== "" && <kbd>{searchKeys}</kbd>}
          </button>
        </>
      )}

      {subPage && (
        <button
          type="button"
          className="top-search top-search-sub"
          aria-label={searchLabel}
          title={searchLabel}
          onClick={onOpenCommandBar}
        >
          <Icon name="search" size="sm" />
          <span className="top-search-text">Search or run a command</span>
          {searchKeys !== "" && <kbd>{searchKeys}</kbd>}
        </button>
      )}

      <div className="top-spacer" />

      <div className="top-actions">
        <button
          type="button"
          className={view.kind === "audio" ? "icon-btn outline active" : "icon-btn outline"}
          aria-label="Audio routing"
          aria-pressed={view.kind === "audio"}
          title="Audio routing"
          onClick={onOpenAudio}
        >
          <Icon name="volume" />
        </button>

        {yoloAgents.length > 0 && (
          <button type="button" className="request-chip" title={`${yoloAgents.join(", ")} never asks first. Change it in Settings.`} onClick={onOpenLevels}>
            <span className="dot" />
            YOLO: {yoloAgents.length === 1 ? yoloAgents[0] : `${yoloAgents.length} agents`}
          </button>
        )}
        {agentUses.map((use) => (
          <button
            key={`${use.serial}-${use.agentName}`}
            type="button"
            className="request-chip"
            disabled={!use.canStop}
            title={
              use.canStop
                ? `${use.agentName} uses the ${use.what}. Click to stop it.`
                : `${use.agentName} records the ${use.what} for a moment.`
            }
            onClick={() => onStopAgentUse(use.serial)}
          >
            <span className="dot live" />
            {use.agentName}: {use.what}
          </button>
        ))}
        {combinedOn && (
          <button type="button" className="request-chip" title="The combined camera is on. Open it." onClick={onOpenCombined}>
            <span className="dot live" />
            Combined camera
          </button>
        )}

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

        <div className="pop-wrap">
          <button
            ref={controlButton}
            type="button"
            className="control-chip"
            aria-haspopup="menu"
            aria-expanded={openMenu === "control"}
            aria-controls="control-menu"
            aria-label={`Control: ${readOnly ? "Read-only for agents" : CONTROL_MODE_LABELS[controlMode]}${givenTo === undefined ? "" : `, belongs to ${givenTo}`}`}
            disabled={controlDisabled}
            title={
              controlDisabled
                ? "Connect or select a phone first, then choose who can act on it."
                : "Who can act on the selected device. Shared holds agents while you use it."
            }
            data-tour="control-switch"
            onClick={() => toggleMenu("control")}
          >
            <span className={`dot ${readOnly || controlMode === "you" ? "warn" : controlMode === "shared" ? "ecto" : "ready"}`} />
            <span>{readOnly ? "Read-only" : givenTo !== undefined && controlMode === "shared" ? `${givenTo}'s phone` : CONTROL_MODE_LABELS[controlMode]}</span>
            <Icon name="chevron" size="xs" />
          </button>
          {openMenu === "control" && (
            <div
              id="control-menu"
              ref={controlMenu}
              className="menu control-menu"
              role="menu"
              aria-label="Who can act on this device"
              onKeyDown={(event) => handleMenuKeyDown(event, () => closeMenu(true))}
            >
              <div className="menu-head">
                <span className="label">Control</span>
              </div>
              {CONTROL_MODES.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="menu-item control-item"
                  role="menuitemradio"
                  aria-checked={controlMode === item}
                  onClick={() => {
                    onControlModeChange(item);
                    closeMenu(true);
                  }}
                >
                  <span className="control-item-check">
                    {controlMode === item && <Icon name="check" size="xs" />}
                  </span>
                  <span className="control-item-copy">
                    <span className="control-item-label">{CONTROL_MODE_LABELS[item]}</span>
                    <span className="control-item-note">{CONTROL_NOTES[item]}</span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                className="menu-item control-item"
                role="menuitemcheckbox"
                aria-checked={readOnly}
                onClick={() => {
                  onReadOnlyChange(!readOnly);
                  closeMenu(true);
                }}
              >
                <span className="control-item-check">{readOnly && <Icon name="check" size="xs" />}</span>
                <span className="control-item-copy">
                  <span className="control-item-label">Read-only for agents</span>
                  <span className="control-item-note">They can look, but not touch. Stays on until you turn it off</span>
                </span>
              </button>
              {givenTo !== undefined && (
                <button
                  type="button"
                  className="menu-item control-item"
                  role="menuitem"
                  onClick={() => {
                    onTakeBack();
                    closeMenu(true);
                  }}
                >
                  <span className="control-item-check" />
                  <span className="control-item-copy">
                    <span className="control-item-label">Take back from {givenTo}</span>
                    <span className="control-item-note">It is this agent's own phone. Afterwards it has to ask again</span>
                  </span>
                </button>
              )}
              <p className="menu-hint">Pause is separate and stops every agent on every device.</p>
            </div>
          )}
        </div>

        <UpdateBanner />

        <button
          type="button"
          className={paused ? "btn pause-btn active" : "btn pause-btn"}
          aria-pressed={paused}
          title={paused ? withKeys("Resume agents, macros and scripts", keysFor("pause")) : withKeys("Pause all agents, macros and scripts", keysFor("pause"))}
          onClick={onTogglePause}
          data-tour="pause"
        >
          <Icon name={paused ? "play" : "pause"} size="sm" />
          <span>{paused ? "Resume" : "Pause"}</span>
        </button>

        <button
          type="button"
          className="btn primary connect-btn"
          title={withKeys("Connect a device", keysFor("connect"))}
          data-usage="connect-open"
          onClick={onOpenConnect}
        >
          <Icon name="plug" size="sm" />
          <span className="connect-label">Connect</span>
        </button>

        <button
          type="button"
          className="icon-btn outline theme-btn"
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          data-usage="theme"
          onClick={onToggleTheme}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
      </div>
    </header>
  );
}
