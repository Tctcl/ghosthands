import { useEffect, useRef, useState } from "react";
import type { DualCameraFacing } from "../../../../shared/dual-camera.js";
import { cameraSource } from "../../../../shared/media.js";
import { drawOn, playSource } from "../../media/player";
import type { DualCameraView } from "../../useDualCamera";

/** One side of a phone that shows its front and back camera at once. */
export function DualCanvasCameraView({
  serial,
  facing,
  camera,
  deviceName,
  onStart,
  onStop,
}: {
  readonly serial: string;
  readonly facing: DualCameraFacing;
  readonly camera: DualCameraView;
  readonly deviceName: string;
  readonly onStart: (serial: string) => void;
  readonly onStop: (serial: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showing, setShowing] = useState(false);
  const [problem, setProblem] = useState<string>();
  const state = camera.stateFor(serial);
  const running = state.status === "running";

  useEffect(
    () =>
      playSource(cameraSource(serial, facing), {
        onFrame: (frame, turn) => {
          drawOn(canvasRef.current, frame, turn);
          setShowing(true);
          setProblem(undefined);
        },
        onStop: (message) => {
          setShowing(false);
          setProblem(message);
        },
      }),
    [serial, facing],
  );

  const live = running && showing;
  const error = state.status === "error";
  return (
    <>
      <div className={live ? "canvas-camera-view is-live dual-camera-preview" : "canvas-camera-view hidden"}>
        <div className="dual-camera-live-label" role="status">
          <span className="dot live" aria-hidden="true" />
          {facing === "front" ? "Front camera live" : "Back camera live"}
        </div>
        <canvas ref={canvasRef} className="dual-camera-canvas" />
      </div>
      {!live && (
        <div className="panel-message">
          <strong>
            {error ? "Both cameras are not showing" : `${facing === "front" ? "Front" : "Back"} camera preview is off`}
          </strong>
          <p className="small">
            {error
              ? state.message ?? "The dual-camera preview stopped."
              : problem ?? (running ? `Waiting for the ${facing} camera video.` : `${deviceName} is not sending both camera streams.`)}
          </p>
          {running ? (
            <button type="button" className="btn sm" onClick={() => onStop(serial)}>
              Stop both cameras
            </button>
          ) : (
            <button type="button" className="btn sm primary" onClick={() => onStart(serial)}>
              Start both cameras
            </button>
          )}
        </div>
      )}
    </>
  );
}
