import { Placeholder } from './parts';

/** Two live feeds, and the name other programs see. */
export function CameraDemo() {
  return (
    <div className="cam">
      <Placeholder shot="Front camera, live" ratio="tall" />
      <Placeholder shot="Back camera, live at the same time" ratio="tall" />
      <div className="cam__list" aria-label="Camera list in another program">
        <p className="label">Camera</p>
        <ul>
          <li>Integrated webcam</li>
          <li data-on="true">Ghosthands Camera (Pixel 7 Pro)</li>
          <li>OBS Virtual Camera</li>
        </ul>
        <p className="fine">Drawing of the camera list in a call app.</p>
      </div>
    </div>
  );
}
