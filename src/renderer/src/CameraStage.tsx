import { sanitizeDeviceName, type CameraModeState, type CameraModeInfo } from "../../shared/camera.js";
import { cameraSource } from "../../shared/media.js";
import { Icon } from "./Icons";
import { ProCameraPicture } from "./pro-camera/ProCameraOverlay";
import type { CameraView } from "./useCamera";
import { formatBitrate } from "./useScreenStats";

/** The centre stage for Camera and audio: live camera preview or audio-only state. */
export function CameraStage({
  camera,
  deviceName,
  inPanel = false,
}: {
  camera: CameraView;
  deviceName: string;
  /** The panel's title already says which camera is live. */
  inPanel?: boolean;
}) {
  const state: CameraModeState | undefined = camera.state;
  const running = state?.running === true;
  const audioOnly = state?.audioOnly === true;
  const live = running && !audioOnly;
  const model = sanitizeDeviceName(state?.deviceName ?? deviceName);
  const stream = camera.stream;
  const info: CameraModeInfo | undefined = camera.info;
  const facing = state?.cameraFacing ?? "back";
  const micLabel =
    state?.mic === true
      ? audioOnly
        ? "Phone mic"
        : "Phone mic on"
      : state?.phoneSpeaker === true
        ? "Phone audio on"
        : "No audio";

  return (
    <div className="camera-scene">
      <div className={state?.pro === undefined ? "camera-frame" : "camera-frame has-pro"}>
        <ProCameraPicture
          source={live && state?.serial !== undefined ? cameraSource(state.serial, facing) : undefined}
          running={live}
          audioOnly={audioOnly}
          problem={stream.status === "error" ? stream.message : undefined}
          serial={state?.serial}
          facing={facing}
          camera={camera}
        />
        <div className="cam-top">
          {inPanel ? null : running ? (
            <span className="chip live">
              <span className="dot live" />
              Live · {audioOnly ? "Audio only" : `${state?.cameraFacing === "front" ? "Front" : "Back"} camera`}
            </span>
          ) : (
            <span className="chip">Preview stopped</span>
          )}
          {live && stream.width !== undefined && stream.height !== undefined && (
            <span className="chip">
              {stream.width} × {stream.height}
              {stream.fps === undefined ? "" : ` · ${stream.fps} fps`}
            </span>
          )}
          {!inPanel && state?.startedBy !== undefined && running && <span className="chip">Started by {state.startedBy}</span>}
        </div>
        {!running && (
          <div className="cam-off" role="status">
            <span className="cam-off-icon">
              <Icon name="video" />
            </span>
            <strong>Preview stopped</strong>
            <span>
              The camera and microphone are off. Agents cannot use them while the preview is stopped. Start the camera or
              audio-only mode from the panel on the right.
            </span>
          </div>
        )}
        {running && !inPanel && (
          <div className="cam-bottom">
            <div className="cam-chip">
              {state?.mic === true || state?.phoneSpeaker === true ? micLabel : "No audio"}
              {stream.fps !== undefined ? ` · ${stream.fps} fps` : ""}
              {stream.bitrateKbps !== undefined ? ` · ${formatBitrate(stream.bitrateKbps)}` : ""}
            </div>
            <span className="cam-chip">
              {state?.webcam === true ? "In use as webcam" : info?.virtualCamera.available === true ? "Not the webcam" : "Virtual camera unavailable"}
              {info?.virtualMic.available === true ? " · Virtual mic ready" : ""}
            </span>
          </div>
        )}
      </div>
      <p className="cam-caption small muted">
        {model === undefined ? "Pick a phone in the panel on the right." : `Device names use ${model}.`} Windows uses
        DirectShow; Linux uses v4l2loopback and PipeWire.
      </p>
    </div>
  );
}
