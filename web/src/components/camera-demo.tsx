import { Placeholder } from './parts';

/** Two live feeds, side by side. */
export function CameraDemo() {
  return (
    <div className="cam">
      <Placeholder shot="Front camera, live" ratio="tall" />
      <Placeholder shot="Back camera, live at the same time" ratio="tall" />
    </div>
  );
}
