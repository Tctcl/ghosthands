import { useEffect, useState, type ReactNode } from "react";
import type { AudioSetupPlan } from "../../../shared/audio.js";
import { CAMERA_GUIDE_URL } from "../../../shared/camera.js";
import { Icon } from "../Icons";
import { useCamera } from "../useCamera";
import { detectMediaSetup } from "./setupDetection";
import { MicIcon } from "./SetupIcons";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function MediaStep() {
  const camera = useCamera();
  const [plan, setPlan] = useState<AudioSetupPlan>();
  const [audioChecked, setAudioChecked] = useState(false);
  const [addingCamera, setAddingCamera] = useState(false);
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.audioSetupPlan().then(
      (next) => {
        if (cancelled) return;
        setPlan(next);
        setAudioChecked(true);
      },
      () => {
        if (cancelled) return;
        setAudioChecked(true);
        setMessage({ ok: false, text: "Could not read this computer's audio devices. You can add them later in Settings." });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const media = detectMediaSetup(plan, camera.info);
  const audioGuide = plan?.guideUrl ?? CAMERA_GUIDE_URL;
  const cameraGuide = camera.info?.virtualCamera.guideUrl ?? CAMERA_GUIDE_URL;

  const addCamera = async (): Promise<void> => {
    if (addingCamera) return;
    setAddingCamera(true);
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.registerCamera();
      if (!outcome.ok) {
        setMessage({ ok: false, text: outcome.error });
        return;
      }
      await camera.refreshInfo();
      setMessage({
        ok: true,
        text: "The camera helper is registered. Other programs can now see the virtual camera.",
      });
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setAddingCamera(false);
    }
  };

  interface MediaRow {
    readonly id: string;
    readonly title: string;
    readonly sub: string;
    readonly detail: string;
    readonly icon: ReactNode;
    readonly tone: "mic" | "speaker" | "camera";
    readonly known: boolean;
    readonly found: boolean;
    readonly add: ReactNode;
  }

  const rows: readonly MediaRow[] = [
    {
      id: "mic",
      title: "Virtual mic",
      sub: media.mic ? "Phone mic is ready." : "Phone microphone",
      detail: "Lets other apps pick up the phone mic.",
      icon: <MicIcon size={18} />,
      tone: "mic",
      known: audioChecked,
      found: media.mic,
      add: (
        <a className="btn primary" href={audioGuide} target="_blank" rel="noreferrer">
          Add
        </a>
      ),
    },
    {
      id: "speaker",
      title: "Virtual speaker",
      sub: "Let PC apps play audio into a phone or Switch.",
      detail: "Create a virtual speaker when you need one.",
      icon: <Icon name="volume" size="sm" />,
      tone: "speaker",
      known: audioChecked,
      found: media.speaker,
      add: (
        <a className="btn primary" href={audioGuide} target="_blank" rel="noreferrer">
          Add
        </a>
      ),
    },
    {
      id: "camera",
      title: "Virtual camera",
      sub: "Use a panel as a webcam in other apps.",
      detail: "Create a virtual camera when you need one.",
      icon: <Icon name="camera" size="sm" />,
      tone: "camera",
      known: camera.info !== undefined,
      found: media.camera,
      add:
        camera.info?.platform === "win32" ? (
          <button type="button" className="btn primary" disabled={addingCamera} onClick={() => void addCamera()}>
            {addingCamera ? "Adding" : "Add"}
          </button>
        ) : (
          <a className="btn primary" href={cameraGuide} target="_blank" rel="noreferrer">
            Add
          </a>
        ),
    },
  ];

  return (
    <div className="setup-media">
      <div className="setup-media-list">
        {rows.map((row) => (
          <article key={row.id} className="setup-media-row">
            <span className={`setup-media-icon ${row.tone}`}>{row.icon}</span>
            <div className="setup-media-copy">
              <h2 className="setup-media-title">{row.title}</h2>
              <p className="setup-media-sub">{row.sub}</p>
              <p className="setup-media-detail">{row.detail}</p>
            </div>
            <div className="setup-media-state">
              {!row.known ? (
                <span className="small muted">Checking</span>
              ) : row.found ? (
                <span className="setup-done-text">
                  <Icon name="check" size="sm" />
                  Already set up, we will not change it
                </span>
              ) : (
                row.add
              )}
            </div>
          </article>
        ))}
      </div>

      {message !== undefined && (
        <p className={message.ok ? "setup-message ok" : "setup-message error"} role="status">
          {message.text}
        </p>
      )}

      <div className="setup-defaults-note">
        <span className="setup-defaults-line">
          <Icon name="check" size="sm" />
          PC default devices are never changed.
        </span>
        <span className="small muted">You can add or remove these later in Settings &rarr; Audio and video.</span>
      </div>
    </div>
  );
}
