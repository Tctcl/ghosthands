import { useEffect, useState } from "react";
import {
  AUDIO_CHANNEL_OPTIONS,
  CAMERA_FPS,
  CAMERA_RESOLUTIONS,
  type CameraFacing,
  type CameraInfo,
} from "../../../../shared/camera.js";
import type { AppSettings } from "../../../../shared/settings.js";
import {
  CAMERA_SOUNDS,
  cameraLensKey,
  cameraSound,
  loadCameraPrefs,
  saveCameraPrefs,
  type CameraPrefs,
} from "../../cameraPrefs";
import type { CameraStream } from "../../useCamera";
import { formatBitrate } from "../../useScreenStats";
import { browserStorage } from "../../canvas/useCanvasRoom";

/** Picture and sound choices in a camera panel's menu. A running camera restarts with the new choice. */
export function CameraOptions({
  serial,
  facing,
  audio,
  live,
  stream,
  onRestart,
}: {
  readonly serial: string;
  readonly facing: CameraFacing;
  readonly audio: AppSettings["audio"];
  readonly live: boolean;
  readonly stream: CameraStream;
  readonly onRestart: () => void;
}) {
  const [prefs, setPrefs] = useState<CameraPrefs>(() => loadCameraPrefs(browserStorage()));
  const [cameras, setCameras] = useState<readonly CameraInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.listCameras(serial).then(
      (list) => {
        if (!cancelled && list.ok) setCameras(list.cameras.filter((camera) => camera.facing === facing));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [serial, facing]);

  const change = (next: CameraPrefs): void => {
    setPrefs(next);
    saveCameraPrefs(browserStorage(), next);
    if (live) onRestart();
  };

  const lensKey = cameraLensKey(serial, facing);
  const lens = prefs.lenses[lensKey] ?? "";
  const sound = cameraSound(prefs, audio);

  return (
    <div className="pop-fields">
      {cameras.length > 1 && (
        <label className="pop-field">
          <span>Lens</span>
          <select
            className="input"
            value={lens}
            onChange={(event) => {
              const { [lensKey]: _previous, ...others } = prefs.lenses;
              const id = event.target.value;
              change({ ...prefs, lenses: id === "" ? others : { ...others, [lensKey]: id } });
            }}
          >
            <option value="">Phone's default</option>
            {cameras.map((camera) => (
              <option key={camera.id} value={camera.id}>
                {camera.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="pop-field">
        <span>Resolution</span>
        <select
          className="input"
          value={`${prefs.width}x${prefs.height}`}
          onChange={(event) => {
            const next = CAMERA_RESOLUTIONS.find((option) => `${option.width}x${option.height}` === event.target.value);
            if (next !== undefined) change({ ...prefs, width: next.width, height: next.height });
          }}
        >
          {CAMERA_RESOLUTIONS.map((option) => (
            <option key={option.label} value={`${option.width}x${option.height}`}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="pop-field">
        <span>Frame rate</span>
        <select
          className="input"
          value={String(prefs.fps)}
          onChange={(event) => change({ ...prefs, fps: Number(event.target.value) })}
        >
          {CAMERA_FPS.map((option) => (
            <option key={option} value={String(option)}>
              {option} fps
            </option>
          ))}
        </select>
      </label>
      <label className="pop-field">
        <span>Sound</span>
        <select
          className="input"
          value={sound}
          onChange={(event) => {
            const next = CAMERA_SOUNDS.find((option) => option.value === event.target.value);
            if (next !== undefined) change({ ...prefs, sound: next.value });
          }}
        >
          {CAMERA_SOUNDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {sound !== "none" && (
        <label className="pop-field">
          <span>Channels</span>
          <select
            className="input"
            value={String(prefs.channels)}
            onChange={(event) => change({ ...prefs, channels: event.target.value === "1" ? 1 : 2 })}
          >
            {AUDIO_CHANNEL_OPTIONS.map((option) => (
              <option key={option.value} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {live && stream.status === "running" && stream.width !== undefined && stream.height !== undefined && (
        <p className="pop-live">
          Now {stream.width} x {stream.height}
          {stream.fps === undefined ? "" : `, ${stream.fps} fps`}
          {stream.bitrateKbps === undefined ? "" : `, ${formatBitrate(stream.bitrateKbps)}`}
        </p>
      )}
    </div>
  );
}
