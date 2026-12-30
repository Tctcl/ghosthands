import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { drawOn, playSource } from "./media/player";

/** The live picture of one running camera, with room for controls on top of it. */
export function CameraPreview({
  source,
  running,
  audioOnly,
  problem,
  pictureRef,
  onFrame,
  children,
}: {
  readonly source: string | undefined;
  readonly running: boolean;
  readonly audioOnly: boolean;
  /** Why the camera stopped. */
  readonly problem?: string | undefined;
  readonly pictureRef?: RefObject<HTMLCanvasElement | null>;
  /** Called when the first frame or a frame of a new size is drawn. */
  readonly onFrame?: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const ownRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = pictureRef ?? ownRef;
  const [showing, setShowing] = useState(false);
  const [decodeProblem, setDecodeProblem] = useState<string>();
  const frameSize = useRef("");

  useEffect(() => {
    frameSize.current = "";
    if (source === undefined) return;
    return playSource(source, {
      onFrame: (frame) => {
        drawOn(canvasRef.current, frame);
        const size = `${canvasRef.current?.width ?? 0}x${canvasRef.current?.height ?? 0}`;
        if (size !== frameSize.current) {
          frameSize.current = size;
          onFrame?.();
        }
        setShowing(true);
        setDecodeProblem(undefined);
      },
      onStop: (message) => {
        setShowing(false);
        setDecodeProblem(message);
      },
    });
  }, [source, canvasRef, onFrame]);

  const showCanvas = running && showing;
  return (
    <div className="camera-preview">
      <canvas ref={canvasRef} className={showCanvas ? "camera-canvas" : "camera-canvas hidden"} />
      {children}
      {!showCanvas && (
        <p className="body muted camera-preview-text">
          {audioOnly && !running
            ? "Audio-only mode does not start the camera. Other programs use the virtual microphone."
            : !running
              ? "Start the camera to see a live preview."
              : problem ?? decodeProblem ?? "Connecting to the phone camera."}
        </p>
      )}
    </div>
  );
}
