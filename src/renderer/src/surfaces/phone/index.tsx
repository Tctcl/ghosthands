import { useState, type ReactNode } from "react";
import { isReady } from "../../../../shared/devices.js";
import { deviceColorValue } from "../../../../shared/looks.js";
import { screenSource } from "../../../../shared/media.js";
import { MAIN_DISPLAY } from "../../../../shared/screen.js";
import { Icon } from "../../Icons";
import { ScreenView } from "../../ScreenView";
import { DeviceIconGlyph } from "../../settings/DeviceIcon";
import { WarningIcon } from "../../canvas/CanvasIcons";
import { displayForScreenRef, isMainScreenRef } from "../../canvas/screens";
import { startedScreens } from "../../canvas/started";
import { usePictureTurn } from "../../usePictureTurn";
import type { Surface, SurfaceAction, SurfaceChip, SurfacePanel, SurfaceProps, SurfaceStatus } from "../contract";
import {
  audioAction,
  audioRoutingRow,
  deviceControl,
  sourceActions,
  useDeviceSignals,
  useShareControl,
} from "../shared";
import { useSurfaceServices } from "../services";
import { CanvasNavBar } from "./NavBar";
import { RecordMenu } from "./RecordMenu";

function usePhonePanel(props: SurfaceProps): SurfacePanel {
  const services = useSurfaceServices();
  const { screen, panelId } = props;
  const display = displayForScreenRef(screen) ?? MAIN_DISPLAY;
  const deviceKey = screen.deviceKey;
  const device = services.device;
  const ready = device !== undefined && isReady(device);
  const mainScreen = isMainScreenRef(screen);
  const [pictureTurn, setPictureTurn] = usePictureTurn(deviceKey, display);
  const signals = useDeviceSignals(deviceKey, services);
  const share = useShareControl({
    source: screenSource(deviceKey, display),
    deviceKey,
    services,
    ...(props.closeSettings === undefined ? {} : { closeSettings: props.closeSettings }),
  });
  const [, setStarted] = useState(false);
  const started = startedScreens.has(screen.id);

  const actions: SurfaceAction[] = [
    ...sourceActions(screen, panelId, services.onSwitchSource),
    share.action,
    ...(started
      ? [
          {
            id: "record",
            label: "Record video",
            icon: <span className="record-dot" aria-hidden="true" />,
            control: <RecordMenu serial={deviceKey} display={display} name={services.deviceName} />,
          },
        ]
      : []),
    ...(mainScreen && services.onUnlock !== undefined
      ? [
          {
            id: "unlock",
            label: "Unlock with saved PIN",
            title: "Unlock with saved PIN",
            icon: <Icon name="key" size="sm" />,
            onClick: () => services.onUnlock?.(deviceKey),
          },
        ]
      : []),
    audioAction(deviceKey, services.deviceName, services),
  ];

  const chips: SurfaceChip[] = [];
  if (mainScreen && services.doctorWarnings > 0) {
    chips.push({
      id: "doctor",
      text: `${services.doctorWarnings} warning${services.doctorWarnings === 1 ? "" : "s"}`,
      title: "Open the device doctor",
      icon: <WarningIcon size={11} />,
      tone: "warning",
      onClick: () => services.onOpenWorkspace(deviceKey),
    });
  }
  if (services.many?.onBroadcast !== undefined) {
    chips.push({
      id: "linked",
      text: "Linked",
      title: "What you do here goes to every ticked screen",
      live: true,
    });
  }
  if (services.game !== undefined) {
    chips.push({
      id: "game",
      text: services.game.editing ? "Placing" : "Playing",
      title: "Keys, mouse and gamepad play on this phone",
      icon: <Icon name="gamepad" size="xs" />,
    });
  }
  if (share.inObs) {
    chips.push({
      id: "obs",
      text: "In OBS",
      title: "OBS is showing this right now",
      live: true,
    });
  }

  let content: ReactNode;
  if (!started) {
    content = (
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
    );
  } else if (device === undefined) {
    content = (
      <div className="panel-message">
        <strong>Device disconnected</strong>
        <p className="small">Ghosthands no longer sees this device. Reconnect it, or remove this panel.</p>
      </div>
    );
  } else if (!ready) {
    content = (
      <div className="panel-message">
        <strong>{device.state === "unauthorized" ? "Allow USB debugging" : "Device not ready"}</strong>
        <p className="small">
          {device.state === "unauthorized"
            ? "Unlock the phone and accept the USB debugging prompt for this computer."
            : `adb reports this device as ${device.state}. Reconnect it and try again.`}
        </p>
      </div>
    );
  } else {
    content = (
      <ScreenView
        serial={deviceKey}
        display={display}
        name={services.deviceName}
        turn={pictureTurn}
        onUserInput={() => services.onUserInput(deviceKey)}
        {...(services.game === undefined ? {} : { game: services.game })}
        {...(services.many?.onBroadcast === undefined
          ? {}
          : { broadcast: { active: true, onInput: services.many.onBroadcast } })}
      />
    );
  }

  const nav =
    started && ready ? (
      <CanvasNavBar
        serial={deviceKey}
        display={display}
        onUserInput={() => services.onUserInput(deviceKey)}
        onBroadcast={services.many?.onBroadcast}
        turn={pictureTurn}
        onTurn={setPictureTurn}
      />
    ) : null;

  const status: SurfaceStatus =
    device === undefined
      ? { kind: "gone", label: "Device disconnected" }
      : !ready
        ? {
            kind: "warning",
            label: device.state === "unauthorized" ? "Allow USB debugging" : "Device not ready",
          }
        : !started
          ? { kind: "idle", label: "Not started" }
          : { kind: "live" };

  const look = services.look;
  const settings = (
    <>
      {audioRoutingRow(deviceKey, signals.linksText, services, props.closeSettings)}
      {share.settingsRow}
      {display === MAIN_DISPLAY && (
        <button
          type="button"
          className="pop-row"
          data-usage="games-open"
          onClick={() => {
            props.closeSettings?.();
            services.onOpenGames(panelId);
          }}
        >
          <span className="pop-row-main">
            <Icon name="gamepad" size="sm" />
            <span>Game controls</span>
          </span>
          <span className="pop-meta">{services.game === undefined ? "" : "On"}</span>
        </button>
      )}
      <button
        type="button"
        className="pop-row"
        onClick={() => {
          props.closeSettings?.();
          void window.ghosthands.popOutStage({ serial: deviceKey, display: display ?? MAIN_DISPLAY });
        }}
      >
        <span className="pop-row-main">
          <Icon name="popout" size="sm" />
          <span>Pop out window</span>
        </span>
      </button>
      <p className="pop-foot">Applies to this panel only.</p>
    </>
  );

  return {
    title: services.deviceName,
    ...(screen.subtitle === "" ? {} : { subtitle: screen.subtitle }),
    icon: look === undefined ? <Icon name="phone" size="sm" /> : <DeviceIconGlyph icon={look.icon} size="sm" />,
    ...(look === undefined ? {} : { color: deviceColorValue(look.color) }),
    className: `kind-${screen.kind}`,
    status,
    control: deviceControl(services.control, deviceKey),
    chips,
    indicators: signals.indicators,
    actions,
    ...(services.many === undefined
      ? {}
      : {
          tick: {
            label: `Tick ${services.deviceName} for many phones`,
            checked: services.many.picked,
            onChange: services.many.onToggle,
          },
        }),
    settings,
    body: (
      <>
        {content}
        {nav}
      </>
    ),
    turn: pictureTurn,
    closing: "Close panel",
    onClose: services.onClose,
    onSettingsOpen: share.close,
  };
}

export const phoneSurface: Surface = {
  kinds: ["display", "virtual"],
  size: (screen) => (screen.kind === "virtual" ? { w: 2, h: 1 } : { w: 1, h: 2 }),
  // Phone screens are upright. Virtual screens are wide.
  pictureAspect: (screen) => (screen.kind === "virtual" ? 16 / 9 : 9 / 19.5),
  saved: true,
  doctorTarget: (screen, device) =>
    device !== undefined && isReady(device) ? { kind: "android", id: screen.deviceKey } : undefined,
  usePanel: usePhonePanel,
};
