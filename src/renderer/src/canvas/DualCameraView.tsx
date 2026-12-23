import { useEffect, useRef, useState } from "react";
import type { CameraStreamStatus } from "../../../shared/camera.js";
import type { DualCameraFacing } from "../../../shared/dual-camera.js";
import { avcDecoderConfiguration, avcSample } from "../../../shared/h264.js";
import type { DualCameraView } from "../useDualCamera";

/** Decodes one side of the paired AVC session into its canvas panel. */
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
  readonly onStop: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [decoderStatus, setDecoderStatus] = useState<CameraStreamStatus | "idle">("idle");
  const [decoderMessage, setDecoderMessage] = useState<string>();
  const subscribe = camera.subscribe;
  const state = camera.state;
  const running = state.serial === serial && state.status === "running";

  useEffect(() => {
    let decoder: VideoDecoder | undefined;
    let waitingForKey = true;
    const closeDecoder = (): void => {
      if (decoder !== undefined && decoder.state !== "closed") decoder.close();
      decoder = undefined;
      waitingForKey = true;
    };
    const unsubscribe = subscribe(facing, (event) => {
      if (event.type === "config") {
        closeDecoder();
        decoder = new VideoDecoder({
          output: (frame) => {
            setDecoderStatus("running");
            setDecoderMessage(undefined);
            const canvas = canvasRef.current;
            const context = canvas?.getContext("2d");
            if (canvas !== null && canvas !== undefined && context !== null && context !== undefined) {
              if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
                canvas.width = frame.displayWidth;
                canvas.height = frame.displayHeight;
              }
              context.drawImage(frame, 0, 0, canvas.width, canvas.height);
            }
            frame.close();
          },
          error: (error) => {
            setDecoderStatus("error");
            setDecoderMessage(`Video decoding failed: ${error.message}`);
          },
        });
        try {
          decoder.configure({
            codec: "avc1.42e01f",
            description: avcDecoderConfiguration(event.data),
            optimizeForLatency: true,
          });
          setDecoderStatus("starting");
          setDecoderMessage(undefined);
          waitingForKey = true;
        } catch (error) {
          setDecoderStatus("error");
          setDecoderMessage(error instanceof Error ? error.message : String(error));
        }
        return;
      }
      if (decoder === undefined || decoder.state !== "configured") return;
      if (waitingForKey && !event.key) return;
      waitingForKey = false;
      try {
        decoder.decode(
          new EncodedVideoChunk({
            type: event.key ? "key" : "delta",
            timestamp: event.pts,
            data: avcSample(event.data),
          }),
        );
      } catch (error) {
        setDecoderStatus("error");
        setDecoderMessage(error instanceof Error ? error.message : String(error));
      }
    });
    return () => {
      unsubscribe();
      closeDecoder();
    };
  }, [subscribe, facing]);

  if (running && decoderStatus === "running") {
    return (
      <div className="canvas-camera-view is-live dual-camera-preview">
        <div className="dual-camera-live-label" role="status">
          <span className="dot live" aria-hidden="true" />
          {facing === "front" ? "Front camera live" : "Back camera live"}
        </div>
        <canvas ref={canvasRef} className="dual-camera-canvas" />
      </div>
    );
  }

  const error = state.serial === serial && state.status === "error";
  return (
    <div className="panel-message">
      <strong>{error ? "Both cameras are not showing" : `${facing === "front" ? "Front" : "Back"} camera preview is off`}</strong>
      <p className="small">
        {error
          ? state.message ?? "The dual-camera preview stopped."
          : decoderStatus === "error"
            ? decoderMessage ?? "The camera stream could not be decoded."
            : decoderStatus === "starting"
              ? `Waiting for the ${facing} camera video.`
              : `${deviceName} is not sending both camera streams.`}
      </p>
      {state.status === "running" && (
        <button type="button" className="btn sm" onClick={onStop}>
          Stop both cameras
        </button>
      )}
      {(!running || decoderStatus === "error") && (
        <button type="button" className="btn sm primary" onClick={() => onStart(serial)}>
          Start both cameras
        </button>
      )}
    </div>
  );
}
