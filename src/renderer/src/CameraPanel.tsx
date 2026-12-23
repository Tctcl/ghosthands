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
  type CameraInfo,
  type CameraSource,
} from "../../shared/camera.js";
import type { AppSettings } from "../../shared/settings.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { backendDetail, DriverChecklist } from "./CameraPage";
import { ReportProblemLink } from "./diagnostics/ReportProblemLink";
import { currentCameraPrefs } from "./cameraPrefs";
import type { CameraView } from "./useCamera";
import { formatBitrate } from "./useScreenStats";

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

/** The right mode panel for Camera and audio. It fits on one screen using tabs and disclosures. */
export function CameraPanel({
  devices,
  result,
  camera,
  preferredSerial,
  settings,
}: {
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  camera: CameraView;
  preferredSerial?: string | undefined;
  settings?: AppSettings | undefined;
}) {
  const ready = devices.filter(isReady);
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const activeSerial =
    selectedSerial !== undefined && ready.some((device) => device.serial === selectedSerial)
      ? selectedSerial
      : preferredSerial !== undefined && ready.some((device) => device.serial === preferredSerial)
        ? preferredSerial
        : ready[0]?.serial;
  const [tab, setTab] = useState<"camera" | "audio" | "setup">("camera");
  const [audioOnly, setAudioOnly] = useState<boolean>(DEFAULT_CAMERA_SETTINGS.audioOnly);
  const [source, setSource] = useState<CameraSource>(() => ({ kind: "facing", facing: currentCameraPrefs().facing }));
  const [resolution, setResolution] = useState<{ width: number; height: number }>(() => ({
    width: DEFAULT_CAMERA_SETTINGS.width,
    height: DEFAULT_CAMERA_SETTINGS.height,
  }));
  const [fps, setFps] = useState<number>(DEFAULT_CAMERA_SETTINGS.fps);
  const [mic, setMic] = useState<boolean>(() => currentCameraPrefs().mic);
  const [phoneSpeaker, setPhoneSpeaker] = useState<boolean>(
    settings?.audio.forwarding ?? DEFAULT_CAMERA_SETTINGS.phoneSpeaker,
  );
  const [audioSampleRate, setAudioSampleRate] = useState<AudioSampleRate>(
    settings?.audio.sampleRate ?? DEFAULT_CAMERA_SETTINGS.audioSampleRate,
  );
  const [audioChannels, setAudioChannels] = useState<AudioChannels>(DEFAULT_CAMERA_SETTINGS.audioChannels);
  const [audioBufferMs, setAudioBufferMs] = useState<AudioBufferSize>(
    settings?.audio.bufferMs ?? DEFAULT_CAMERA_SETTINGS.audioBufferMs,
  );
  const [cameraList, setCameraList] = useState<{
    readonly serial: string;
    readonly cameras: readonly CameraInfo[];
    readonly error?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [registeringCamera, setRegisteringCamera] = useState(false);
  const [cameraRegisterMessage, setCameraRegisterMessage] = useState<string>();
  const [cameraRegisterError, setCameraRegisterError] = useState<string>();
  const [route, setRoute] = useState<{ readonly serial: string; readonly label: string }>();

  const running = camera.state?.running === true;
  const activePhone = ready.find((device) => device.serial === activeSerial);
  const activeModel = activePhone === undefined ? undefined : sanitizeDeviceName(displayName(activePhone));
  const cameraName = cameraNameFor(activeModel, settings?.audio.cameraName);
  const micName = micNameFor(activeModel, settings?.audio.micName);
  const cameras = cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.cameras : [];
  const cameraListError = cameraList !== undefined && cameraList.serial === activeSerial ? cameraList.error : undefined;
  const stream = camera.stream;
  const info = camera.info;

  useEffect(() => {
    if (activeSerial === undefined || audioOnly) return;
    let cancelled = false;
    const serial = activeSerial;
    void window.ghosthands
      .listCameras(serial)
      .then((list) => {
        if (cancelled) return;
        setCameraList(list.ok ? { serial, cameras: list.cameras } : { serial, cameras: [], error: list.error });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setCameraList({ serial, cameras: [], error: cause instanceof Error ? cause.message : String(cause) });
      });
    return () => {
      cancelled = true;
    };
  }, [activeSerial, audioOnly]);

  useEffect(() => {
    if (activeSerial === undefined) return;
    const serial = activeSerial;
    let cancelled = false;
    const refresh = (): void => {
      void window.ghosthands
        .audioRoute(serial)
        .then((routeInfo) => {
          if (!cancelled) setRoute({ serial, label: routeInfo.label });
        })
        .catch(() => {
          if (!cancelled) setRoute({ serial, label: "Audio route unknown" });
        });
    };
    refresh();
    const unsubscribe = window.ghosthands.onAudioState(() => refresh());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeSerial]);

  const routeLabel = route !== undefined && route.serial === activeSerial ? route.label : undefined;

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

  const registerCamera = async () => {
    setRegisteringCamera(true);
    setCameraRegisterMessage(undefined);
    setCameraRegisterError(undefined);
    try {
      const outcome = await window.ghosthands.registerCamera();
      if (!outcome.ok) {
        setCameraRegisterError(outcome.error);
        return;
      }
      await camera.refreshInfo();
      setCameraRegisterMessage("The virtual camera is added. Restart programs that are already open so they can see it.");
    } catch (cause) {
      setCameraRegisterError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRegisteringCamera(false);
    }
  };

  const liveState = camera.state;
  const liveAudioOnly = liveState?.audioOnly === true;
  const cameraOptions: readonly CameraInfo[] = cameras.some((entry) => entry.id === (source.kind === "id" ? source.id : ""))
    ? cameras
    : source.kind === "id"
      ? [...cameras, { id: source.id, label: `Camera ${source.id}` }]
      : cameras;
  const guide = buildDriverSetupGuide(info?.platform, activeModel);
  const sampleRateNote = AUDIO_SAMPLE_RATE_OPTIONS.find((option) => option.value === audioSampleRate)?.note ?? "";

  return (
    <div className="panel-stack camera-panel">
      <header className="panel-head">
        <h2>Camera and audio</h2>
        <p>Phone camera and microphone for this computer.</p>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Camera and audio sections">
        <button type="button" role="tab" aria-selected={tab === "camera"} onClick={() => setTab("camera")}>
          Camera
        </button>
        <button type="button" role="tab" aria-selected={tab === "audio"} onClick={() => setTab("audio")}>
          Audio
        </button>
        <button type="button" role="tab" aria-selected={tab === "setup"} onClick={() => setTab("setup")}>
          Setup
        </button>
      </div>

      <form className="panel-content camera-form" onSubmit={(event) => void start(event)}>
        {result?.ok === false && (
          <p className="notice small">
            <strong>adb is not ready.</strong> {result.error}
          </p>
        )}
        {ready.length === 0 && (
          <p className="small muted">Connect a phone with USB debugging on, then pick it here.</p>
        )}

        {tab === "camera" && (
          <div className="panel-content-inner" role="tabpanel" aria-label="Camera source">
            <section className="panel-section">
              <label className="field">
                <span className="small muted">Phone</span>
                <select
                  className="input"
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
              <label className="switch-row">
                <span className="switch-copy">
                  <span className="switch-title">Audio only</span>
                  <span className="switch-sub">Use the phone as a microphone or audio source, no camera</span>
                </span>
                <input
                  className="switch-input"
                  type="checkbox"
                  checked={audioOnly}
                  disabled={running || busy}
                  onChange={(event) => changeAudioOnly(event.target.checked)}
                />
                <span className="switch" />
              </label>
              {!audioOnly && (
                <>
                  <label className="field">
                    <span className="small muted">Source</span>
                    <select
                      className="input"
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
                  <div className="field-grid">
                    <label className="field">
                      <span className="small muted">Resolution</span>
                      <select
                        className="input"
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
                    <label className="field">
                      <span className="small muted">Frame rate</span>
                      <select
                        className="input"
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
                  <div className="perf-line">
                    <span>Live: {stream.fps === undefined ? "—" : stream.fps} fps</span>
                    <span>{formatBitrate(stream.bitrateKbps)}</span>
                    <span>
                      {stream.width === undefined || stream.height === undefined
                        ? "— × —"
                        : `${stream.width} × ${stream.height}`}
                    </span>
                  </div>
                </>
              )}
              <p className="hint">
                Other programs see {cameraName} for the camera and {micName} for the microphone.
              </p>
            </section>
          </div>
        )}

        {tab === "audio" && (
          <div className="panel-content-inner" role="tabpanel" aria-label="Audio settings">
            <section className="panel-section">
              {audioOnly ? (
                <label className="field">
                  <span className="small muted">Audio source</span>
                  <select
                    className="input"
                    value={audioSource === "output" ? "output" : "mic"}
                    disabled={running || busy}
                    onChange={(event) => changeAudioSource(event.target.value)}
                  >
                    <option value="mic">Phone mic</option>
                    <option value="output">Phone audio (apps and media)</option>
                  </select>
                </label>
              ) : (
                <>
                  <label className="switch-row">
                    <span className="switch-copy">
                      <span className="switch-title">Phone mic</span>
                      <span className="switch-sub">
                        {info?.virtualMic.backend === "vb-cable" ? "Output: CABLE Input" : micName}
                      </span>
                    </span>
                    <input
                      className="switch-input"
                      type="checkbox"
                      checked={mic}
                      disabled={running || busy}
                      onChange={(event) => setMic(event.target.checked)}
                    />
                    <span className="switch" />
                  </label>
                  <label className="switch-row">
                    <span className="switch-copy">
                      <span className="switch-title">Phone speaker to PC</span>
                      <span className="switch-sub">Play phone audio on this computer</span>
                    </span>
                    <input
                      className="switch-input"
                      type="checkbox"
                      checked={phoneSpeaker}
                      disabled={running || busy}
                      onChange={(event) => setPhoneSpeaker(event.target.checked)}
                    />
                    <span className="switch" />
                  </label>
                </>
              )}
              <p className="hint">One audio source streams at a time. Only one app can record Phone mic.</p>
              {routeLabel !== undefined && routeLabel !== "Audio route unknown" && (
                <p className="hint">{routeLabel}.</p>
              )}
              <div className="field-grid">
                <label className="field">
                  <span className="small muted">Audio quality</span>
                  <select
                    className="input"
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
                <label className="field">
                  <span className="small muted">Channels</span>
                  <select
                    className="input"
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
              <p className="hint">{sampleRateNote}</p>
              <label className="field">
                <span className="small muted">Buffer size</span>
                <select
                  className="input"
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
              </label>
            </section>
          </div>
        )}

        {tab === "setup" && (
          <div className="panel-content-inner" role="tabpanel" aria-label="Device names and drivers">
            <section className="panel-section">
              <div className="section-label">
                <span>Device names</span>
                <span className="label-extra">{activeModel ?? "No phone"}</span>
              </div>
              <div className="card mini-rows">
                <div className="mini-row">
                  <span className="mv">Virtual camera</span>
                  <span className="mk">{cameraName}</span>
                </div>
                <div className="mini-row">
                  <span className="mv">Virtual microph</span>
                  <span className="mk">
                    {info?.virtualMic.backend === "vb-cable" ? "CABLE Output (VB-Audio)" : micName}
                  </span>
                </div>
              </div>
            </section>
            <section className="panel-section">
              <div className="section-label">
                <span>Backends</span>
                <button type="button" className="btn link-muted" onClick={() => void camera.refreshInfo()}>
                  Re-check
                </button>
              </div>
              <div className="card mini-rows">
                <div className="mini-row">
                  <span className="mv">
                    <span className={`dot ${info?.virtualCamera.available === true ? "ecto" : "warn"}`} /> Virtual camera
                  </span>
                  <span className="mk">
                    {info === undefined ? "Checking" : info.virtualCamera.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="mini-row">
                  <span className="mv">
                    <span className={`dot ${info?.virtualMic.available === true ? "ecto" : "warn"}`} /> Virtual mic
                  </span>
                  <span className="mk">
                    {info === undefined ? "Checking" : info.virtualMic.available ? "Available" : "Unavailable"}
                  </span>
                </div>
              </div>
              {info !== undefined && (
                <p className="hint">
                  {backendDetail(info.virtualCamera)} {backendDetail(info.virtualMic)}
                </p>
              )}
              {info?.platform === "win32" && info.virtualCamera.available !== true && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={registeringCamera}
                  data-usage="virtual-camera-add"
                  onClick={() => void registerCamera()}
                >
                  {registeringCamera ? "Adding" : "Add virtual camera"}
                </button>
              )}
              {cameraRegisterMessage !== undefined && <p className="hint">{cameraRegisterMessage}</p>}
              {cameraRegisterError !== undefined && (
                <p className="error-text small">
                  {cameraRegisterError}
                  <ReportProblemLink what="The virtual camera could not be set up." />
                </p>
              )}
              {info !== undefined && (info.virtualCamera.available !== true || info.virtualMic.available !== true) && (
                <a className="doc-link small" href={info.virtualCamera.guideUrl ?? CAMERA_GUIDE_URL} target="_blank" rel="noreferrer">
                  Camera and audio setup guide
                </a>
              )}
            </section>
            {guide.platform !== "other" && (
              <details className="panel-disclosure">
                <summary>Driver checklist</summary>
                <p className="hint">
                  These steps run on your PC when you choose. Ghosthands shows the commands as text and never runs them for
                  you.
                </p>
                <DriverChecklist info={info} deviceName={activeModel} onRecheck={() => void camera.refreshInfo()} />
              </details>
            )}
          </div>
        )}

        {error !== undefined && (
          <p className="error-text small">
            {error}
            <ReportProblemLink what="The camera failed." />
          </p>
        )}

        <div className="panel-foot camera-foot">
          {running ? (
            <button type="button" className="btn primary block" disabled={busy} onClick={() => void stop()} data-usage={liveAudioOnly ? "sound-stop" : "camera-stop"}>
              {liveAudioOnly ? "Stop audio" : "Stop camera"}
            </button>
          ) : (
            <button type="submit" className="btn primary block" disabled={busy || activeSerial === undefined} data-usage={audioOnly ? "sound-start" : "camera-start"}>
              {audioOnly ? "Start audio only" : "Start camera"}
            </button>
          )}
          <p className="hint foot-note">
            {running
              ? `Streaming from ${activePhone === undefined ? activeSerial : displayName(activePhone)}.`
              : "Only one app can record Phone mic at a time. If another app takes it, the stream stops and says so."}
          </p>
        </div>
      </form>
    </div>
  );
}
