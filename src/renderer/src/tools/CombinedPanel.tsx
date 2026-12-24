import { useEffect, useRef, useState } from "react";
import { COMBINED_LAYOUTS } from "../../../shared/combined-layout.js";
import { COMBINED_HEIGHT, COMBINED_SOURCE, COMBINED_WIDTH } from "../../../shared/media.js";
import { combinedCamera, useCombinedCamera } from "../media/combined";
import { copyObsAddress, useInObs } from "../media/obsUse";
import { ToolSidebar } from "./ToolSidebar";

export interface CombinedChoice {
  readonly source: string;
  readonly label: string;
}

/** Puts several screens and cameras in one picture for Discord, Teams or OBS. */
export function CombinedPanel({
  choices,
  onClose,
}: {
  /** Screens and cameras on the canvas. */
  readonly choices: readonly CombinedChoice[];
  readonly onClose: () => void;
}) {
  const camera = useCombinedCamera();
  const inObs = useInObs(COMBINED_SOURCE);
  const preview = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState<{ readonly ok: boolean; readonly text: string }>();
  const on = camera.status === "on";
  // A source stays listed when its panel is closed, so it can still be taken out.
  const listed = [
    ...choices,
    ...camera.sources
      .filter((source) => !choices.some((choice) => choice.source === source))
      .map((source) => ({ source, label: "Closed panel" })),
  ];

  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => {
      if (preview.current !== null) combinedCamera.drawPreview(preview.current);
    }, 100);
    return () => clearInterval(timer);
  }, [on]);

  const copy = async (): Promise<void> => {
    const problem = await copyObsAddress(COMBINED_SOURCE);
    setCopied(problem === undefined ? { ok: true, text: "Copied. Add a Browser source in OBS and paste it as the URL." } : { ok: false, text: problem });
  };

  return (
    <ToolSidebar
      title="Combined camera"
      note="Several screens and cameras in one picture."
      closeLabel="Close combined camera"
      onClose={onClose}
    >
      <section className="panel-section">
        <div className="section-label">
          <span>In the picture</span>
        </div>
        {listed.length === 0 ? (
          <p className="small muted">Put a screen or camera on the canvas first.</p>
        ) : (
          listed.map((choice) => (
            <label key={choice.source} className="check-row">
              <input
                type="checkbox"
                checked={camera.sources.includes(choice.source)}
                onChange={() => combinedCamera.toggleSource(choice.source)}
              />
              <span>{choice.label}</span>
            </label>
          ))
        )}
        <p className="small muted">Only what is running shows up. Ticking a camera doesn't start it.</p>
      </section>

      <section className="panel-section">
        <div className="section-label">
          <span>Layout</span>
        </div>
        <div className="segmented" role="group" aria-label="Layout">
          {COMBINED_LAYOUTS.map((layout) => (
            <button
              key={layout.id}
              type="button"
              aria-pressed={camera.layout === layout.id}
              onClick={() => combinedCamera.setLayout(layout.id)}
            >
              {layout.label}
            </button>
          ))}
        </div>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Use as webcam</span>
            <span className="switch-sub">
              {camera.isWebcam ? "On. Pick Ghosthands Camera in your call." : "Shows up in Discord, Teams and other programs."}
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={camera.wantWebcam}
            onChange={(event) => combinedCamera.setWantWebcam(event.target.checked)}
          />
          <span className="switch" />
        </label>
      </section>

      <section className="panel-section">
        {on && (
          <canvas
            ref={preview}
            className="combined-preview"
            width={COMBINED_WIDTH / 2}
            height={COMBINED_HEIGHT / 2}
            aria-label="Combined picture"
          />
        )}
        <button
          type="button"
          className={on ? "btn sm" : "btn sm primary"}
          disabled={camera.status === "starting" || (!on && camera.sources.length === 0)}
          onClick={on ? combinedCamera.stop : combinedCamera.start}
        >
          {on ? "Stop combined camera" : camera.status === "starting" ? "Starting" : "Start combined camera"}
        </button>
        <button type="button" className="btn sm" onClick={() => void copy()}>
          Copy address for OBS
        </button>
        {inObs && <p className="small">OBS is showing it.</p>}
        {camera.message !== undefined && (
          <p className="small error-text" role="alert">
            {camera.message}
          </p>
        )}
        {copied !== undefined && (
          <p className={copied.ok ? "small muted" : "small error-text"} role="status">
            {copied.text}
          </p>
        )}
      </section>
    </ToolSidebar>
  );
}
