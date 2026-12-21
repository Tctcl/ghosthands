import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import {
  CAMERA_FPS,
  CAMERA_GUIDE_URL,
  CAMERA_RESOLUTIONS,
  DEFAULT_CAMERA_SETTINGS,
  type Availability,
  type CameraEvent,
  type CameraInfo,
  type CameraModeInfo,
  type CameraSource,
  type CameraStreamStatus,
} from "../../shared/camera.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import type { CameraView } from "./useCamera";

const STATUS_TEXT: Readonly<Record<string, string>> = {
  mf: "Windows 11 virtual camera through Media Foundation (MFCreateVirtualCamera).",
  directshow:
    "Windows 10 virtual camera through a DirectShow filter. Media Foundation-only apps such as the Windows Camera app will not see it.",
  v4l2loopback: "Linux virtual camera through v4l2loopback and ffmpeg.",
  "vb-cable": "VB-Cable was found. CABLE Input is ready for the phone microphone.",
  pipewire: "Linux virtual microphone through PipeWire.",
  unsupported: "Available on this computer.",
};

function backendDetail(availability: Availability): string {
  if (!availability.available) return availability.reason ?? "This backend is not available on this computer.";
  return STATUS_TEXT[availability.backend] ?? "Available on this computer.";
}

function encodeSource(source: CameraSource): string {
  return source.kind === "facing" ? `facing:${source.facing}` : `id:${source.id}`;
}

function decodeSource(value: string): CameraSource {
  if (value === "facing:front") return { kind: "facing", facing: "front" };
  if (value === "facing:back") return { kind: "facing", facing: "back" };
  if (value.startsWith("id:")) {
    const id = value.slice(3);
    if (/^\d+(,\d+)*$/.test(id)) return { kind: "id", id };
  }
  return { kind: "facing", facing: "back" };
}

function resolutionValue(width: number, height: number): string {
  return `${width}x${height}`;
}

function parseResolution(value: string): { width: number; height: number } {
  const [widthText, heightText] = value.split("x");
  const width = Number(widthText);
  const height = Number(heightText);
  if (Number.isInteger(width) && Number.isInteger(height)) return { width, height };
  return { width: DEFAULT_CAMERA_SETTINGS.width, height: DEFAULT_CAMERA_SETTINGS.height };
}

/** Camera and audio mode: pick a phone camera, see a live preview and check the virtual backends. */
export function CameraPage({
  devices,
  result,
  camera,
  hidden,
}: {
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  camera: CameraView;
  hidden: boolean;
}) {
  const ready = devices.filter(isReady);
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const activeSerial =
    selectedSerial !== undefined && ready.some((device) => device.serial === selectedSerial)
      ? selectedSerial
      : ready[0]?.serial;
  const [source, setSource] = useState<CameraSource>({ kind: "facing", facing: "back" });
  const [resolution, setResolution] = useState<{ width: number; height: number }>(() => ({
    width: DEFAULT_CAMERA_SETTINGS.width,
    height: DEFAULT_CAMERA_SETTINGS.height,
  }));
  const [fps, setFps] = useState<number>(DEFAULT_CAMERA_SETTINGS.fps);
  const [mic, setMic] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.mic);
  const [phoneSpeaker, setPhoneSpeaker] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.phoneSpeaker);
  const [cameraList, setCameraList] = useState<{
    readonly serial: string;
    readonly cameras: readonly CameraInfo[];
    readonly error?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const running = camera.state?.running === true;
  const activePhone = ready.find((device) => device.serial === activeSerial);
  const cameras = cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.cameras : [];
  const cameraListError =
    cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.error : undefined;

  useEffect(() => {
    if (activeSerial === undefined) return;
    let cancelled = false;
    const serial = activeSerial;
    void window.ghosthands
      .listCameras(serial)
      .then((list) => {
        if (cancelled) return;
        setCameraList(
          list.ok
            ? { serial, cameras: list.cameras }
            : { serial, cameras: [], error: list.error },
        );
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setCameraList({ serial, cameras: [], error: cause instanceof Error ? cause.message : String(cause) });
      });
    return () => {
      cancelled = true;
    };
  }, [activeSerial]);

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (activeSerial === undefined) {
      setError("Pick a ready phone first. Connect a phone with USB debugging on.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const outcome = await camera.start({
        serial: activeSerial,
        camera: source,
        width: resolution.width,
        height: resolution.height,
        fps,
        mic,
        phoneSpeaker,
      });
      if (!outcome.ok) setError(outcome.error);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await camera.stop();
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const cameraOptions: readonly CameraInfo[] = cameras.some((entry) => entry.id === (source.kind === "id" ? source.id : ""))
    ? cameras
    : source.kind === "id"
      ? [...cameras, { id: source.id, label: `Camera ${source.id}` }]
      : cameras;
  const live = running && camera.state?.serial === activeSerial;

  return (
    <section className="camera-page" aria-labelledby="camera-title" hidden={hidden}>
      <header className="camera-head">
        <div>
          <h1 id="camera-title" className="heading">
            Camera and audio
          </h1>
          <p className="small muted">
            Use your phone's camera here and, when a backend is available, as a virtual camera and microphone for other
            programs on your PC.
          </p>
        </div>
        {running && (
          <span className="presence-badge live-badge" title="The phone camera is in use">
            <span className="dot live" />
            {camera.state?.mic === true ? "Camera and mic" : "Camera"}
          </span>
        )}
      </header>

      <div className="camera-layout">
        <form className="camera-controls" onSubmit={(event) => void start(event)}>
          <h2 className="label">Phone camera</h2>
          {result?.ok === false && (
            <p className="notice small">
              <strong>adb is not ready.</strong> {result.error}
            </p>
          )}
          {ready.length === 0 && (
            <p className="small muted">Connect a phone with USB debugging on, then pick it here.</p>
          )}

          <label className="camera-field">
            <span className="small muted">Phone</span>
            <select
              className="camera-input"
              value={activeSerial ?? ""}
              disabled={running || busy || ready.length === 0}
              onChange={(event) => setSelectedSerial(event.target.value)}
            >
              {ready.length === 0 && <option value="">No ready phone</option>}
              {ready.map((device) => (
                <option key={device.serial} value={device.serial}>
                  {displayName(device)} ({device.serial})
                </option>
              ))}
            </select>
          </label>

          <label className="camera-field">
            <span className="small muted">Camera</span>
            <select
              className="camera-input"
              value={encodeSource(source)}
              disabled={running || busy}
              onChange={(event) => setSource(decodeSource(event.target.value))}
            >
              <option value="facing:front">Front camera</option>
              <option value="facing:back">Back camera</option>
              {cameraOptions.map((entry) => (
                <option key={entry.id} value={`id:${entry.id}`}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          {cameraListError !== undefined && <p className="small muted">The phone's camera list could not be read. Front and back still work.</p>}

          <div className="camera-row">
            <label className="camera-field">
              <span className="small muted">Resolution</span>
              <select
                className="camera-input"
                value={resolutionValue(resolution.width, resolution.height)}
                disabled={running || busy}
                onChange={(event) => setResolution(parseResolution(event.target.value))}
              >
                {CAMERA_RESOLUTIONS.map((option) => (
                  <option key={option.label} value={resolutionValue(option.width, option.height)}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="camera-field">
              <span className="small muted">Frame rate</span>
              <select
                className="camera-input"
                value={String(fps)}
                disabled={running || busy}
                onChange={(event) => setFps(Number(event.target.value))}
              >
                {CAMERA_FPS.map((option) => (
                  <option key={option} value={String(option)}>
                    {option} fps
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="camera-check">
            <input
              type="checkbox"
              checked={mic}
              disabled={running || busy}
              onChange={(event) => setMic(event.target.checked)}
            />
            <span>Microphone on</span>
          </label>
          <label className="camera-check">
            <input
              type="checkbox"
              checked={phoneSpeaker}
              disabled={running || busy}
              onChange={(event) => setPhoneSpeaker(event.target.checked)}
            />
            <span>Phone speaker to PC</span>
          </label>
          <p className="small muted camera-note">
            One audio source streams at a time: the microphone when it is on, otherwise the phone speaker.
          </p>

          {error !== undefined && <p className="error-text small">{error}</p>}

          <div className="camera-actions">
            {running ? (
              <button type="button" className="button primary" disabled={busy} onClick={() => void stop()}>
                Stop camera
              </button>
            ) : (
              <button type="submit" className="button primary" disabled={busy || activeSerial === undefined}>
                Start camera
              </button>
            )}
          </div>
          {live && <p className="small muted camera-note">Streaming from {activePhone === undefined ? activeSerial : displayName(activePhone)}.</p>}
        </form>

        <div className="camera-stage">
          <div className="camera-preview-card">
            <header className="camera-preview-head">
              <h2 className="label">Live preview</h2>
              <span className="small muted">{running ? "Streaming" : "Stopped"}</span>
            </header>
            <CameraPreview running={running} />
          </div>
          <BackendCards info={camera.info} />
        </div>
      </div>
    </section>
  );
}

function BackendCards({ info }: { info: CameraModeInfo | undefined }) {
  return (
    <div className="status-cards">
      <BackendCard title="Virtual camera" availability={info?.virtualCamera} />
      <BackendCard title="Virtual mic" availability={info?.virtualMic} />
    </div>
  );
}

function BackendCard({ title, availability }: { title: string; availability: Availability | undefined }) {
  const href = availability?.guideUrl ?? CAMERA_GUIDE_URL;
  return (
    <article className="status-card" aria-label={title}>
      <div className="status-card-head">
        <h3 className="label">{title}</h3>
        {availability === undefined ? (
          <span className="small muted">Checking</span>
        ) : (
          <span className={`chip label status-chip ${availability.available ? "ok" : "off"}`}>
            <span className={`dot ${availability.available ? "ready" : "warn"}`} />
            {availability.available ? "Available" : "Unavailable"}
          </span>
        )}
      </div>
      <p className="small muted status-card-text">
        {availability === undefined ? "Checking what this computer supports." : backendDetail(availability)}
      </p>
      <a className="doc-link small" href={href} target="_blank" rel="noreferrer">
        Camera and audio setup guide
      </a>
    </article>
  );
}

type PreviewStatus =
  | { readonly state: "idle" }
  | { readonly state: CameraStreamStatus; readonly message?: string };

function CameraPreview({ running }: { running: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<PreviewStatus>({ state: "idle" });

  useEffect(() => {
    let decoder: VideoDecoder | undefined;
    let waitingForKey = true;
    const closeDecoder = () => {
      if (decoder !== undefined && decoder.state !== "closed") decoder.close();
      decoder = undefined;
      waitingForKey = true;
    };
    const draw = (frame: VideoFrame) => {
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
    };
    const unsubscribe = window.ghosthands.onCameraEvent((event: CameraEvent) => {
      switch (event.kind) {
        case "status":
          if (event.status === "error") {
            closeDecoder();
            setStatus({ state: "error", message: event.message ?? "The camera stopped." });
          } else if (event.status === "stopped") {
            closeDecoder();
            setStatus({ state: "stopped" });
          } else {
            setStatus({ state: event.status });
          }
          break;
        case "config":
          closeDecoder();
          decoder = new VideoDecoder({
            output: draw,
            error: (cause) => setStatus({ state: "error", message: `Video decoding failed: ${cause.message}` }),
          });
          decoder.configure({ codec: event.codec, optimizeForLatency: true });
          waitingForKey = true;
          setStatus({ state: "running" });
          break;
        case "frame":
          if (decoder === undefined || decoder.state !== "configured") return;
          if (waitingForKey && !event.key) return;
          waitingForKey = false;
          decoder.decode(new EncodedVideoChunk({ type: event.key ? "key" : "delta", timestamp: event.pts, data: event.data }));
          break;
        case "state":
          break;
      }
    });
    return () => {
      unsubscribe();
      closeDecoder();
    };
  }, []);

  const showCanvas = running && status.state === "running";
  return (
    <div className="camera-preview">
      <canvas ref={canvasRef} className={showCanvas ? "camera-canvas" : "camera-canvas hidden"} />
      {!showCanvas && (
        <p className="body muted camera-preview-text">
          {!running
            ? "Start the camera to see a live preview."
            : status.state === "error"
              ? status.message ?? "The camera stopped."
              : "Connecting to the phone camera."}
        </p>
      )}
    </div>
  );
}
