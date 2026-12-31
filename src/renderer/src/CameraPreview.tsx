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
  const [aspectRatio, setAspectRatio] = useState<number>();
  const frameSize = useRef("");

  useEffect(() => {
    frameSize.current = "";
    if (source === undefined) return;
    return playSource(source, {
      onFrame: (frame, turn) => {
        drawOn(canvasRef.current, frame, turn);
        const canvas = canvasRef.current;
        const size = `${canvas?.width ?? 0}x${canvas?.height ?? 0}`;
        if (size !== frameSize.current) {
          frameSize.current = size;
          if (canvas !== null && canvas.width > 0 && canvas.height > 0) {
            setAspectRatio(canvas.width / canvas.height);
          }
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
    <div
      className="camera-preview"
      style={!showCanvas || aspectRatio === undefined ? undefined : { aspectRatio: String(aspectRatio) }}
    >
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
