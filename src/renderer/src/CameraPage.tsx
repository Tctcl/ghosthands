import { useEffect, useState, type FormEvent } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import {
  AUDIO_BUFFER_OPTIONS,
  AUDIO_CHANNEL_OPTIONS,
  AUDIO_SAMPLE_RATE_OPTIONS,
  CAMERA_FPS,
  CAMERA_GUIDE_URL,
  CAMERA_RESOLUTIONS,
  DEFAULT_CAMERA_SETTINGS,
  buildDriverSetupGuide,
  cameraNameFor,
  micNameFor,
  sanitizeDeviceName,
  type AudioBufferSize,
  type AudioChannels,
  type AudioSampleRate,
  type Availability,
  type CameraInfo,
  type CameraModeInfo,
  type CameraSource,
} from "../../shared/camera.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { cameraSource } from "../../shared/media.js";
import { lensIdSchema } from "../../shared/pro-camera.js";
import { loadCameraPrefs, saveCameraPrefs, subscribeCameraPrefs } from "./cameraPrefs";
import { browserStorage } from "./canvas/useCanvasRoom";
import { ReportProblemLink } from "./diagnostics/ReportProblemLink";
import { ProCameraPicture } from "./pro-camera/ProCameraOverlay";
import type { CameraView } from "./useCamera";

const STATUS_TEXT: Readonly<Record<string, string>> = {
  directshow: "Other programs can pick Ghosthands Camera. The Windows Camera app does not show it.",
  v4l2loopback: "Linux virtual camera through v4l2loopback and ffmpeg.",
  "vb-cable": "VB-Cable was found. CABLE Input is ready for Phone mic.",
  pipewire: "Linux virtual microphone through PipeWire.",
  unsupported: "Available on this computer.",
};

export function backendDetail(availability: Availability): string {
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
    if (lensIdSchema.safeParse(id).success) return { kind: "id", id };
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

/** Camera and audio mode: pick a phone camera or audio-only mode, see a live preview and check the virtual backends. */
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
  const [audioOnly, setAudioOnly] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.audioOnly);
  const [source, setSource] = useState<CameraSource>({ kind: "facing", facing: "back" });
  const [resolution, setResolution] = useState<{ width: number; height: number }>(() => {
    const prefs = loadCameraPrefs(browserStorage());
    return { width: prefs.width, height: prefs.height };
  });
  const [fps, setFps] = useState<number>(() => loadCameraPrefs(browserStorage()).fps);
  const [mic, setMic] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.mic);
  const [phoneSpeaker, setPhoneSpeaker] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.phoneSpeaker);
  const [audioSampleRate, setAudioSampleRate] = useState<AudioSampleRate>(
    DEFAULT_CAMERA_SETTINGS.audioSampleRate,
  );
  const [audioChannels, setAudioChannels] = useState<AudioChannels>(DEFAULT_CAMERA_SETTINGS.audioChannels);
  const [audioBufferMs, setAudioBufferMs] = useState<AudioBufferSize>(DEFAULT_CAMERA_SETTINGS.audioBufferMs);
  const [cameraList, setCameraList] = useState<{
    readonly serial: string;
    readonly cameras: readonly CameraInfo[];
    readonly error?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const running = camera.state?.running === true;
  const activePhone = ready.find((device) => device.serial === activeSerial);
  const activeModel = activePhone === undefined ? undefined : sanitizeDeviceName(displayName(activePhone));
  const cameraName = cameraNameFor(activeModel);
  const micName = micNameFor(activeModel);
  const cameras = cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.cameras : [];
  const cameraListError =
    cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.error : undefined;

  useEffect(
    () =>
      subscribeCameraPrefs((prefs) => {
        setResolution({ width: prefs.width, height: prefs.height });
        setFps(prefs.fps);
      }),
    [],
  );

  useEffect(() => {
    if (activeSerial === undefined || audioOnly) return;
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
  }, [activeSerial, audioOnly]);

  const changeAudioOnly = (checked: boolean): void => {
    setAudioOnly(checked);
    if (checked && !mic && !phoneSpeaker) setMic(true);
  };

  const audioSource = mic ? "mic" : phoneSpeaker ? "output" : "none";

  const changeAudioSource = (value: string): void => {
    setMic(value === "mic");
    setPhoneSpeaker(value === "output");
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (activeSerial === undefined) {
      setError("Pick a ready phone first. Connect a phone with USB debugging on.");
      return;
    }
    if (audioOnly && !mic && !phoneSpeaker) {
      setError("Pick Phone mic or phone audio for audio-only mode.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const lens =
        source.kind === "id" && lensIdSchema.safeParse(source.id).success ? source.id : undefined;
      const outcome = await camera.start({
        serial: activeSerial,
        audioOnly,
        camera: source,
        width: resolution.width,
        height: resolution.height,
        fps,
        mic,
        phoneSpeaker,
        audioSampleRate,
        audioChannels,
        audioBufferMs,
        ...(audioOnly
          ? {}
          : {
              pro: {
                width: resolution.width,
                height: resolution.height,
                fps,
                ...(lens === undefined ? {} : { lens }),
              },
            }),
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
  const liveState = camera.state;
  const liveAudioOnly = liveState?.audioOnly === true;
  const liveLabel = liveAudioOnly
    ? liveState?.mic === true
      ? "Microphone"
      : "Phone audio"
    : liveState?.mic === true
      ? "Camera and mic"
      : liveState?.phoneSpeaker === true
        ? "Camera and phone audio"
        : "Camera";
  const liveTitle = liveAudioOnly
    ? liveState?.mic === true
      ? "Phone mic is in use"
      : "Phone audio is in use"
    : "The phone camera is in use";
  const sampleRateNote = AUDIO_SAMPLE_RATE_OPTIONS.find((option) => option.value === audioSampleRate)?.note ?? "";
  const channelNote = AUDIO_CHANNEL_OPTIONS.find((option) => option.value === audioChannels)?.note ?? "";
  const bufferNote = AUDIO_BUFFER_OPTIONS.find((option) => option.value === audioBufferMs)?.note ?? "";
  const resolutionChoices = CAMERA_RESOLUTIONS.some(
    (option) => option.width === resolution.width && option.height === resolution.height,
  )
    ? CAMERA_RESOLUTIONS
    : [
        { width: resolution.width, height: resolution.height, label: `${resolution.width} x ${resolution.height}` },
        ...CAMERA_RESOLUTIONS,
      ];
  const fpsChoices = (CAMERA_FPS as readonly number[]).includes(fps)
    ? CAMERA_FPS
    : [...CAMERA_FPS, fps].toSorted((left, right) => left - right);

  const changeSize = (next: { width: number; height: number }): void => {
    setResolution(next);
    saveCameraPrefs(browserStorage(), { ...loadCameraPrefs(browserStorage()), width: next.width, height: next.height });
  };

  const changeFps = (next: number): void => {
    setFps(next);
    saveCameraPrefs(browserStorage(), { ...loadCameraPrefs(browserStorage()), fps: next });
  };

  return (
    <section className="camera-page" aria-labelledby="camera-title" hidden={hidden}>
      <header className="camera-head">
        <div>
          <h1 id="camera-title" className="heading">
            Camera and audio
          </h1>
          <p className="small muted">
            Use your phone's camera here and, when a backend is available, as a virtual camera and microphone for other
            programs on your PC. Audio-only mode uses the phone as a microphone or audio source without starting the
            camera.
          </p>
        </div>
        {running && (
          <span className="presence-badge live-badge" title={liveTitle}>
            <span className="dot live" />
            {liveLabel}
            {liveState?.startedBy === undefined ? "" : ` by ${liveState.startedBy}`}
          </span>
        )}
      </header>

      <div className="camera-layout">
        <form className="camera-controls" onSubmit={(event) => void start(event)}>
          <h2 className="label">{audioOnly ? "Phone audio only" : "Phone camera"}</h2>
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

          <label className="camera-check">
            <input
              type="checkbox"
              checked={audioOnly}
              disabled={running || busy}
              onChange={(event) => changeAudioOnly(event.target.checked)}
            />
            <span>Audio only (no camera)</span>
          </label>
          <p className="small muted camera-note">
            Audio-only mode turns the phone into a microphone or sends phone audio to this PC without starting the
            camera.
          </p>

          {!audioOnly && (
            <>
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
              {cameraListError !== undefined && (
                <p className="small muted">The phone's camera list could not be read. Front and back still work.</p>
              )}

              <div className="camera-row">
                <label className="camera-field">
                  <span className="small muted">Resolution</span>
                  <select
                    className="camera-input"
                    value={resolutionValue(resolution.width, resolution.height)}
                    disabled={running || busy}
                    onChange={(event) => changeSize(parseResolution(event.target.value))}
                  >
                    {resolutionChoices.map((option) => (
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
                    onChange={(event) => changeFps(Number(event.target.value))}
                  >
                    {fpsChoices.map((option) => (
                      <option key={option} value={String(option)}>
                        {option} fps
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}

          {audioOnly ? (
            <label className="camera-field">
              <span className="small muted">Audio source</span>
              <select
                className="camera-input"
                value={audioSource === "output" ? "output" : "mic"}
                disabled={running || busy}
                onChange={(event) => changeAudioSource(event.target.value)}
              >
                <option value="mic">Phone mic</option>
                <option value="output">Phone audio (apps and media)</option>
              </select>
              <span className="small muted">
                One audio source streams at a time. The phone's microphone can be recorded by one app at a time.
              </span>
            </label>
          ) : (
            <>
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
            </>
          )}

          <div className="camera-format">
            <h2 className="label">Audio format</h2>
            <div className="camera-row">
              <label className="camera-field">
                <span className="small muted">Sample rate</span>
                <select
                  className="camera-input"
                  value={String(audioSampleRate)}
                  disabled={running || busy}
                  onChange={(event) => {
                    const next = AUDIO_SAMPLE_RATE_OPTIONS.find((option) => String(option.value) === event.target.value);
                    if (next !== undefined) setAudioSampleRate(next.value);
                  }}
                >
                  {AUDIO_SAMPLE_RATE_OPTIONS.map((option) => (
                    <option key={option.value} value={String(option.value)}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="camera-field">
                <span className="small muted">Channels</span>
                <select
                  className="camera-input"
                  value={String(audioChannels)}
                  disabled={running || busy}
                  onChange={(event) => {
                    const next = AUDIO_CHANNEL_OPTIONS.find((option) => String(option.value) === event.target.value);
                    if (next !== undefined) setAudioChannels(next.value);
                  }}
                >
                  {AUDIO_CHANNEL_OPTIONS.map((option) => (
                    <option key={option.value} value={String(option.value)}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="small muted camera-note">{sampleRateNote} {channelNote}</p>
            <label className="camera-field">
              <span className="small muted">Buffer size</span>
              <select
                className="camera-input"
                value={String(audioBufferMs)}
                disabled={running || busy}
                onChange={(event) => {
                  const next = AUDIO_BUFFER_OPTIONS.find((option) => String(option.value) === event.target.value);
                  if (next !== undefined) setAudioBufferMs(next.value);
                }}
              >
                {AUDIO_BUFFER_OPTIONS.map((option) => (
                  <option key={option.value} value={String(option.value)}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="small muted">{bufferNote}</span>
            </label>
          </div>

          <p className="small muted camera-note">
            Other programs see {cameraName} for the camera and {micName} for the microphone.
          </p>

          {error !== undefined && (
            <p className="error-text small">
              {error}
              <ReportProblemLink what="The camera failed." />
            </p>
          )}

          <div className="camera-actions">
            {running ? (
              <button type="button" className="button primary" disabled={busy} onClick={() => void stop()}>
                {liveState?.audioOnly === true ? "Stop audio" : "Stop camera"}
              </button>
            ) : (
              <button type="submit" className="button primary" disabled={busy || activeSerial === undefined}>
                {audioOnly ? "Start audio only" : "Start camera"}
              </button>
            )}
          </div>
          {live && (
            <p className="small muted camera-note">
              {liveAudioOnly ? "Audio-only mode is streaming from " : "Streaming from "}
              {activePhone === undefined ? activeSerial : displayName(activePhone)}.
            </p>
          )}
        </form>

        <div className="camera-stage">
          <div className="camera-preview-card">
            <header className="camera-preview-head">
              <h2 className="label">Live preview</h2>
              <span className="small muted">
                {running ? (liveState?.audioOnly === true ? "Audio only" : "Streaming") : "Stopped"}
              </span>
            </header>
            <ProCameraPicture
              source={
                running && liveState?.audioOnly !== true && (liveState?.serial ?? activeSerial) !== undefined
                  ? cameraSource(liveState?.serial ?? activeSerial ?? "", liveState?.cameraFacing ?? (source.kind === "facing" ? source.facing : "back"))
                  : undefined
              }
              running={running && liveState?.audioOnly !== true}
              audioOnly={audioOnly || liveState?.audioOnly === true}
              serial={liveState?.serial ?? activeSerial}
              facing={liveState?.cameraFacing ?? (source.kind === "facing" ? source.facing : "back")}
              camera={camera}
            />
          </div>
          <BackendCards info={camera.info} cameraName={cameraName} micName={micName} />
          <DriverChecklist info={camera.info} deviceName={activeModel} onRecheck={() => void camera.refreshInfo()} />
        </div>
      </div>
    </section>
  );
}

function BackendCards({
  info,
  cameraName,
  micName,
}: {
  info: CameraModeInfo | undefined;
  cameraName: string;
  micName: string;
}) {
  const micVisibleName = info?.virtualMic.backend === "vb-cable" ? "CABLE Output (VB-Audio Virtual Cable)" : micName;
  return (
    <div className="status-cards">
      <BackendCard title="Virtual camera" availability={info?.virtualCamera} visibleName={cameraName} />
      <BackendCard title="Virtual mic" availability={info?.virtualMic} visibleName={micVisibleName} />
    </div>
  );
}

function BackendCard({
  title,
  availability,
  visibleName,
}: {
  title: string;
  availability: Availability | undefined;
  visibleName: string;
}) {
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
      {availability?.available === true && (
        <p className="small muted status-card-text">Other programs see {visibleName}.</p>
      )}
      <a className="doc-link small" href={href} target="_blank" rel="noreferrer">
        Camera and audio setup guide
      </a>
    </article>
  );
}

export function DriverChecklist({
  info,
  deviceName,
  onRecheck,
}: {
  info: CameraModeInfo | undefined;
  deviceName: string | undefined;
  onRecheck: () => void;
}) {
  const guide = buildDriverSetupGuide(info?.platform, deviceName);
  const [copied, setCopied] = useState<string>();
  const copy = (command: string) => {
    void window.ghosthands
      .copyText(command)
      .then(() => setCopied(command))
      .catch(() => undefined);
  };
  const [adding, setAdding] = useState(false);
  const [addResult, setAddResult] = useState<{ readonly ok: boolean; readonly text: string }>();
  const addCamera = async (): Promise<void> => {
    setAdding(true);
    setAddResult(undefined);
    try {
      const outcome = await window.ghosthands.registerCamera();
      setAddResult(
        outcome.ok
          ? { ok: true, text: "The virtual camera is added. Restart programs that are already open so they can see it." }
          : { ok: false, text: outcome.error },
      );
      if (outcome.ok) onRecheck();
    } catch (error) {
      setAddResult({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setAdding(false);
    }
  };
  if (guide.platform === "other") return null;
  const cameraReady = info?.virtualCamera.available === true;
  const micReady = info?.virtualMic.available === true;
  return (
    <section className="driver-guide" aria-labelledby="driver-guide-title">
      <div className="driver-guide-head">
        <h2 id="driver-guide-title" className="label">
          Driver setup
        </h2>
        <button type="button" className="button" onClick={onRecheck}>
          Re-check
        </button>
      </div>
      <p className="small muted driver-guide-note">
        These steps run on your PC when you choose. Ghosthands shows the commands as text and never runs them for you.
      </p>
      <div className="driver-guide-status">
        <span className={`chip label status-chip ${cameraReady ? "ok" : "off"}`}>
          <span className={`dot ${cameraReady ? "ready" : "warn"}`} />
          Virtual camera {cameraReady ? "ready" : "needs setup"}
        </span>
        <span className={`chip label status-chip ${micReady ? "ok" : "off"}`}>
          <span className={`dot ${micReady ? "ready" : "warn"}`} />
          Virtual mic {micReady ? "ready" : "needs setup"}
        </span>
      </div>
      <ol className="driver-steps">
        {guide.steps.map((step, index) => {
          const ready =
            guide.platform === "windows"
              ? index === 0
                ? micReady
                : cameraReady
              : index === 0
                ? cameraReady && micReady
                : cameraReady;
          return (
            <li key={step.title} className="driver-step">
              <div className="driver-step-head">
                <span className={`dot ${ready ? "ready" : "warn"}`} />
                <h3 className="body">{step.title}</h3>
              </div>
              <p className="small muted driver-step-detail">{step.detail}</p>
              {step.link !== undefined && (
                <a className="doc-link small" href={step.link.url} target="_blank" rel="noreferrer">
                  {step.link.label}
                </a>
              )}
              {guide.platform === "windows" && index === 1 && !ready && (
                <button type="button" className="button" disabled={adding} onClick={() => void addCamera()}>
                  {adding ? "Adding" : "Add virtual camera"}
                </button>
              )}
              {guide.platform === "windows" && index === 1 && addResult !== undefined && (
                <p className={addResult.ok ? "small" : "small error-text"} role={addResult.ok ? "status" : "alert"}>
                  {addResult.text}
                </p>
              )}
              {step.commands?.map((entry) => (
                <div key={`${entry.label}-${entry.command}`} className="setup-command">
                  <span className="small muted">{entry.label}</span>
                  <div className="setup-command-row">
                    <code className="code setup-command-text">{entry.command}</code>
                    <button type="button" className="button" onClick={() => copy(entry.command)}>
                      {copied === entry.command ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

