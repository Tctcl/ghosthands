import { isReady } from "../../../../shared/devices.js";
import type { CameraFacing } from "../../../../shared/camera.js";
import { cameraSource } from "../../../../shared/media.js";
import { MAIN_DISPLAY } from "../../../../shared/screen.js";
import { Icon } from "../../Icons";
import { facingForScreenRef, isDualCameraScreenRef } from "../../canvas/screens";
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
import { CameraOptions } from "./CameraOptions";
import { CanvasCameraView } from "./CameraView";
import { DualCanvasCameraView } from "./DualCameraView";

function useCameraPanel(props: SurfaceProps): SurfacePanel {
  const services = useSurfaceServices();
  const { screen, panelId } = props;
  const deviceKey = screen.deviceKey;
  const facing: CameraFacing = facingForScreenRef(screen) ?? "back";
  const dual = isDualCameraScreenRef(screen);
  const device = services.device;
  const ready = device !== undefined && isReady(device);
  const [pictureTurn] = usePictureTurn(deviceKey, MAIN_DISPLAY);
  const signals = useDeviceSignals(deviceKey, services);
  const cameraState = signals.camera.state;
  const cameraLive = signals.cameraOnDevice && cameraState?.cameraFacing === facing;
  const sharedWebcam = cameraLive && cameraState?.webcam === true;
  const canBeWebcam = !dual && signals.camera.info?.virtualCamera.available === true;
  const source = cameraSource(deviceKey, facing);
  const dualState = services.dualCamera.stateFor(deviceKey);
  const share = useShareControl({
    source,
    deviceKey,
    services,
    facing,
    cameraLive,
    sharedWebcam,
    canBeWebcam,
    ...(props.closeSettings === undefined ? {} : { closeSettings: props.closeSettings }),
  });

  const actions: SurfaceAction[] = [
    ...sourceActions(screen, panelId, services.onSwitchSource),
    share.action,
    audioAction(deviceKey, services.deviceName, services),
  ];

  const chips: SurfaceChip[] = [];
  if (share.inObs) {
    chips.push({
      id: "obs",
      text: "In OBS",
      title: "OBS is showing this right now",
      live: true,
    });
  }
  if (sharedWebcam) {
    chips.push({
      id: "webcam",
      text: `Webcam: ${services.deviceName}`,
      title: "This camera is shared as a webcam",
      live: true,
    });
  }

  const status: SurfaceStatus = dual
    ? dualState.status === "running"
      ? { kind: "live" }
      : dualState.status === "error"
        ? { kind: "warning", label: "Both cameras are not showing" }
        : { kind: "idle", label: "Preview off" }
    : cameraLive
      ? { kind: "live" }
      : !ready
        ? { kind: "warning", label: "Device not ready" }
        : { kind: "idle", label: "Preview off" };

  const settings = (
    <>
      {audioRoutingRow(deviceKey, signals.linksText, services, props.closeSettings)}
      {share.settingsRow}
      {!dual && (
        <CameraOptions
          key={screen.id}
          serial={deviceKey}
          facing={facing}
          audio={services.audioDefaults}
          live={cameraLive}
          stream={signals.camera.stream}
          onRestart={() => void services.onStartCamera(deviceKey, facing)}
        />
      )}
      <p className="pop-foot">Used by every phone camera on this PC.</p>
    </>
  );

  const body = dual ? (
    <DualCanvasCameraView
      serial={deviceKey}
      facing={facing}
      camera={services.dualCamera}
      deviceName={services.deviceName}
      onStart={services.onStartDualCamera}
      onStop={services.onStopDualCamera}
    />
  ) : (
    <CanvasCameraView
      serial={deviceKey}
      facing={facing}
      camera={signals.camera}
      deviceName={services.deviceName}
      ready={ready}
      problem={services.cameraProblem}
      onStart={(serial, side) => void services.onStartCamera(serial, side)}
      onStop={services.onStopCamera}
    />
  );

  return {
    title: screen.title,
    subtitle: services.deviceName,
    icon: <Icon name="camera" size="sm" />,
    className: `kind-${screen.kind}`,
    status,
    control: deviceControl(services.control, deviceKey),
    chips,
    indicators: signals.indicators,
    actions,
    settings,
    body,
    turn: pictureTurn,
    closing: "Close panel",
    onClose: services.onClose,
    onSettingsOpen: share.close,
  };
}

export const cameraSurface: Surface = {
  kinds: ["front-cam", "back-cam", "dual-front-cam", "dual-back-cam"],
  size: () => ({ w: 1, h: 2 }),
  pictureAspect: () => 9 / 19.5,
  saved: true,
  doctorTarget: (screen, device) =>
    device !== undefined && isReady(device) ? { kind: "android", id: screen.deviceKey } : undefined,
  usePanel: useCameraPanel,
};
