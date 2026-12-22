import { useEffect, useState } from "react";
import {
  CAMERA_GUIDE_URL,
  cameraNameFor,
  micNameFor,
  sanitizeDeviceName,
  type CameraFacing,
} from "../../../shared/camera.js";
import { displayName, isReady } from "../../../shared/devices.js";
import type { AppSettings } from "../../../shared/settings.js";
import { backendDetail, DriverChecklist } from "../CameraPage";
import { currentCameraPrefs, saveCameraPrefs } from "../cameraPrefs";
import { useCamera } from "../useCamera";
import { useDevices } from "../useDevices";

/**
 * Optional setup step for the phone camera and microphone. It reuses the camera backend check, the
 * driver checklist from Camera mode and the saved device names, and never runs a command itself.
 */
export function CameraSetupStep() {
  const camera = useCamera();
  const devices = useDevices();
  const [prefs, setPrefs] = useState(currentCameraPrefs);
  const [settings, setSettings] = useState<AppSettings>();
  const [cameraBase, setCameraBase] = useState("");
  const [micBase, setMicBase] = useState("");
  const [nameMessage, setNameMessage] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const [registering, setRegistering] = useState(false);
  const [registerMessage, setRegisterMessage] = useState<string>();
  const [registerError, setRegisterError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.settingsGet().then(
      (value) => {
        if (cancelled) return;
        setSettings(value);
        setCameraBase(value.audio.cameraName);
        setMicBase(value.audio.micName);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const info = camera.info;
  const ready = devices?.ok === true ? devices.devices.filter(isReady) : [];
  const phone = ready[0];
  const model = phone === undefined ? undefined : sanitizeDeviceName(displayName(phone));
  const cameraReady = info?.virtualCamera.available === true;
  const micReady = info?.virtualMic.available === true;

  const choose = (next: { facing?: CameraFacing; mic?: boolean }): void => {
    const merged = { ...prefs, ...next };
    setPrefs(merged);
    try {
      saveCameraPrefs(window.localStorage, merged);
    } catch {
      // The choice then lasts for this window only.
    }
  };

  const saveNames = async (): Promise<void> => {
    if (settings === undefined) return;
    setNameMessage(undefined);
    setNameError(undefined);
    try {
      const outcome = await window.ghosthands.settingsSet({
        ...settings,
        audio: { ...settings.audio, cameraName: cameraBase.trim(), micName: micBase.trim() },
      });
      if (!outcome.ok) {
        setNameError(outcome.error);
        return;
      }
      setSettings(outcome.settings);
      setNameMessage("Names saved. Other programs see them the next time the camera starts.");
    } catch (cause) {
      setNameError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const register = async (): Promise<void> => {
    setRegistering(true);
    setRegisterMessage(undefined);
    setRegisterError(undefined);
    try {
      const outcome = await window.ghosthands.registerCamera();
      if (!outcome.ok) {
        setRegisterError(outcome.error);
        return;
      }
      await camera.refreshInfo();
      setRegisterMessage("The camera helper is registered. Other programs can now see the virtual camera.");
    } catch (cause) {
      setRegisterError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRegistering(false);
    }
  };

  return (
    <div className="setup-stack camera-setup">
      <p className="body">
        This step is optional. It checks the virtual camera and microphone that other programs will see, and lets you
        choose which phone camera to use.
      </p>

      <div className="setup-status" aria-live="polite">
        <div className="driver-guide-status">
          <span className={`chip label status-chip ${cameraReady ? "ok" : "off"}`}>
            <span className={`dot ${cameraReady ? "ready" : "warn"}`} />
            Virtual camera {info === undefined ? "checking" : cameraReady ? "ready" : "needs setup"}
          </span>
          <span className={`chip label status-chip ${micReady ? "ok" : "off"}`}>
            <span className={`dot ${micReady ? "ready" : "warn"}`} />
            Virtual mic {info === undefined ? "checking" : micReady ? "ready" : "needs setup"}
          </span>
        </div>
        {info !== undefined && (
          <p className="small muted">
            {backendDetail(info.virtualCamera)} {backendDetail(info.virtualMic)}
          </p>
        )}
        {info?.platform === "win32" && !cameraReady && (
          <div className="setup-actions">
            <button type="button" className="btn xs" disabled={registering} onClick={() => void register()}>
              {registering ? "Registering camera" : "Register camera (needs admin once)"}
            </button>
          </div>
        )}
        {registerMessage !== undefined && <p className="small setup-ok">{registerMessage}</p>}
        {registerError !== undefined && <p className="small error-text">{registerError}</p>}
        {info !== undefined && (!cameraReady || !micReady) && (
          <a className="doc-link small" href={info.virtualCamera.guideUrl ?? CAMERA_GUIDE_URL} target="_blank" rel="noreferrer">
            Camera and audio setup guide
          </a>
        )}
      </div>

      <DriverChecklist info={info} deviceName={model} onRecheck={() => void camera.refreshInfo()} />

      <div className="setup-status">
        <h3 className="label">Phone camera and microphone</h3>
        <p className="small muted">{phone === undefined ? "No ready phone yet. You can change this later in Camera mode." : `Using ${displayName(phone)}.`}</p>
        <div className="segmented" role="group" aria-label="Phone camera">
          <button type="button" aria-pressed={prefs.facing === "back"} onClick={() => choose({ facing: "back" })}>
            Back camera
          </button>
          <button type="button" aria-pressed={prefs.facing === "front"} onClick={() => choose({ facing: "front" })}>
            Front camera
          </button>
        </div>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Use the phone microphone</span>
            <span className="switch-sub">Sends the phone mic to the virtual microphone when the camera starts.</span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={prefs.mic}
            onChange={(event) => choose({ mic: event.target.checked })}
          />
          <span className="switch" />
        </label>
      </div>

      <div className="setup-status">
        <h3 className="label">Device names</h3>
        <div className="field-grid">
          <label className="field">
            <span className="small muted">Camera name</span>
            <input className="input" value={cameraBase} onChange={(event) => setCameraBase(event.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Microphone name</span>
            <input className="input" value={micBase} onChange={(event) => setMicBase(event.target.value)} />
          </label>
        </div>
        <p className="small muted">
          Other programs list them as {cameraNameFor(model, cameraBase)} and {micNameFor(model, micBase)}.
        </p>
        <div className="setup-actions">
          <button type="button" className="btn xs" disabled={settings === undefined} onClick={() => void saveNames()}>
            Save names
          </button>
        </div>
        {nameMessage !== undefined && <p className="small setup-ok">{nameMessage}</p>}
        {nameError !== undefined && <p className="small error-text">{nameError}</p>}
      </div>
    </div>
  );
}
