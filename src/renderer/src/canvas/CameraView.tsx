import type { CameraFacing } from "../../../shared/camera.js";
import { CameraStage } from "../CameraStage";
import type { CameraView } from "../useCamera";

export function CanvasCameraView({
  serial,
  facing,
  camera,
  deviceName,
  ready,
  problem,
  onStart,
  onStop,
}: {
  readonly serial: string;
  readonly facing: CameraFacing;
  readonly camera: CameraView;
  readonly deviceName: string;
  readonly ready: boolean;
  /** Why this camera could not start. */
  readonly problem: string | undefined;
  readonly onStart: (serial: string, facing: CameraFacing) => void;
  readonly onStop: () => void;
}) {
  const state = camera.state;
  const running = state?.running === true;
  const label = facing === "front" ? "Front camera" : "Back camera";

  if (running && state.serial === serial && state.cameraFacing === facing && state.audioOnly !== true) {
    return (
      <div className="canvas-camera-view is-live">
        <CameraStage camera={camera} deviceName={deviceName} />
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="panel-message">
        <strong>Device not ready</strong>
        <p className="small">Connect {deviceName} with USB debugging on to use its camera.</p>
      </div>
    );
  }

  if (running) {
    const elsewhere =
      state.serial !== undefined && state.serial !== serial
        ? `The camera is already in use on ${state.deviceName ?? state.serial}.`
        : `The ${state.audioOnly === true ? "microphone" : state.cameraFacing === "front" ? "front" : "back"} camera is in use.`;
    return (
      <div className="panel-message">
        <strong>{label} is not showing</strong>
        <p className="small">{elsewhere} Stop it, then start {label.toLowerCase()}.</p>
        <button type="button" className="btn sm" onClick={onStop}>
          Stop camera
        </button>
        <button type="button" className="btn sm primary" onClick={() => onStart(serial, facing)}>
          Use {label.toLowerCase()}
        </button>
      </div>
    );
  }

  return (
    <div className="panel-message canvas-camera-off">
      <span className="panel-message-icon" aria-hidden="true">
        <svg className="canvas-svg" width="22" height="22" viewBox="0 0 24 24">
          <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
          <path d="M15.5 10.5l5-3v9l-5-3z" />
        </svg>
      </span>
      <strong>{label} preview is off</strong>
      <p className="small">
        Start it to see {deviceName} here. When the virtual camera is available, it can also be used as a webcam.
      </p>
      {problem !== undefined && (
        <p className="small error-text" role="alert">
          {problem}
        </p>
      )}
      <button type="button" className="btn sm primary" onClick={() => onStart(serial, facing)}>
        Start {label.toLowerCase()}
      </button>
    </div>
  );
}
