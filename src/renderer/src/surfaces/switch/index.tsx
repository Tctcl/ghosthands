import { useState, type ReactNode } from "react";
import { MAIN_DISPLAY } from "../../../../shared/screen.js";
import { switchDeviceKey } from "../../audio/routing";
import { Icon } from "../../Icons";
import { WarningIcon } from "../../canvas/CanvasIcons";
import { startedScreens } from "../../canvas/started";
import { usePictureTurn } from "../../usePictureTurn";
import type { Surface, SurfaceAction, SurfaceChip, SurfacePanel, SurfaceProps, SurfaceStatus } from "../contract";
import { audioAction, audioRoutingRow, deviceControl, useDeviceSignals } from "../shared";
import { useSurfaceServices } from "../services";
import { SwitchView } from "./SwitchView";

function useSwitchPanel(props: SurfaceProps): SurfacePanel {
  const services = useSurfaceServices();
  const { screen } = props;
  const deviceKey = screen.deviceKey;
  const deviceName = screen.title;
  const audioKey = switchDeviceKey(deviceKey);
  const [pictureTurn] = usePictureTurn(deviceKey, MAIN_DISPLAY);
  const signals = useDeviceSignals(deviceKey, services);
  const [, setStarted] = useState(false);
  const started = startedScreens.has(screen.id);

  const actions: SurfaceAction[] = [
    ...(services.onUnlock === undefined
      ? []
      : [
          {
            id: "unlock",
            label: "Unlock with saved PIN",
            title: "Unlock with saved PIN",
            icon: <Icon name="key" size="sm" />,
            onClick: () => services.onUnlock?.(deviceKey),
          },
        ]),
    audioAction(audioKey, deviceName, services),
  ];

  const chips: SurfaceChip[] = [];
  if (services.doctorWarnings > 0) {
    chips.push({
      id: "doctor",
      text: `${services.doctorWarnings} warning${services.doctorWarnings === 1 ? "" : "s"}`,
      title: "Open the device doctor",
      icon: <WarningIcon size={11} />,
      tone: "warning",
      onClick: () => services.onOpenWorkspace(deviceKey),
    });
  }

  const body: ReactNode = !started ? (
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
  ) : (
    <SwitchView ip={deviceKey} name={screen.title} />
  );

  const status: SurfaceStatus = started ? { kind: "live" } : { kind: "idle", label: "Not started" };

  const settings = (
    <>
      {audioRoutingRow(audioKey, signals.linksText, services, props.closeSettings)}
      <p className="pop-foot">Applies to this panel only.</p>
    </>
  );

  return {
    title: screen.title,
    ...(screen.subtitle === "" ? {} : { subtitle: screen.subtitle }),
    icon: <Icon name="gamepad" size="sm" />,
    className: `kind-${screen.kind}`,
    status,
    control: deviceControl(services.control, deviceKey, false),
    chips,
    indicators: signals.indicators,
    actions,
    settings,
    body,
    turn: pictureTurn,
    closing: "Close panel",
    onClose: services.onClose,
  };
}

export const switchSurface: Surface = {
  kinds: ["switch"],
  size: () => ({ w: 2, h: 2 }),
  pictureAspect: () => 4 / 3,
  saved: true,
  doctorTarget: (screen) => ({ kind: "switch", id: screen.deviceKey }),
  usePanel: useSwitchPanel,
};
