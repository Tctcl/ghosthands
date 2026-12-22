import { Canvas, type CanvasProps } from "./canvas/Canvas";

/** The centre of the shell: the canvas for the current room. */
export function MainArea(props: CanvasProps) {
  return (
    <div className="main-area">
      <Canvas {...props} />
    </div>
  );
}
