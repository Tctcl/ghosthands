import { Canvas, type CanvasProps } from "./canvas/Canvas";

/** The centre of the shell: the canvas for the current room. */
export function MainArea({
  hidden = false,
  inert = false,
  ...props
}: CanvasProps & { readonly hidden?: boolean; readonly inert?: boolean }) {
  return (
    <div className="main-area" hidden={hidden} inert={inert}>
      <Canvas {...props} />
    </div>
  );
}
