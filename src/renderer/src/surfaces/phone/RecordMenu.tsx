import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { RECORDING_LAYERS, RECORDING_LAYER_LABELS, type RecordingLayer } from "../../../../shared/recordings.js";
import { screenKey } from "../../../../shared/screen.js";
import { useFloating } from "../../floating";
import { onRecordingState, recordingState, startRecording, stopRecording } from "../../recording/recorder";
import "../../recording/recording.css";

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The record button of a phone's panel: pick what to record, then stop with the red button. */
export function RecordMenu({ serial, display, name }: { serial: string; display: string; name: string }) {
  const recording = useSyncExternalStore(onRecordingState, recordingState);
  const here = recording?.screen === screenKey(serial, display);
  const [open, setOpen] = useState(false);
  const [layers, setLayers] = useState<ReadonlySet<RecordingLayer>>(new Set(["phone-with-cursors"]));
  const [note, setNote] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [now, setNow] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useFloating(open, wrapRef, menuRef, "bottom");

  useEffect(() => {
    if (!here) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [here]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && wrapRef.current?.contains(event.target) !== true) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (here) {
    return (
      <button
        type="button"
        className="record-stop"
        aria-label="Stop recording"
        title="Stop recording"
        onClick={(event) => {
          event.stopPropagation();
          void stopRecording().then((problem) => {
            setNote(problem === undefined ? { ok: true, text: "Saved." } : { ok: false, text: problem });
            setOpen(true);
          });
        }}
      >
        <span className="record-square" aria-hidden="true" />
        REC {clock(now - recording.startedAt)}
      </button>
    );
  }

  const toggle = (layer: RecordingLayer): void => {
    const next = new Set(layers);
    if (!next.delete(layer)) next.add(layer);
    setLayers(next);
  };
  const start = async (): Promise<void> => {
    setOpen(false);
    const problem = await startRecording(
      serial,
      display,
      name,
      RECORDING_LAYERS.filter((layer) => layers.has(layer)),
    );
    if (problem === undefined) return;
    setNote({ ok: false, text: problem });
    setOpen(true);
  };

  return (
    <div className="panel-share-wrap" ref={wrapRef}>
      <button
        type="button"
        className="panel-ctl"
        aria-label="Record video"
        title="Record video"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={recording !== undefined}
        onClick={(event) => {
          event.stopPropagation();
          setNote(undefined);
          setOpen(!open);
        }}
      >
        <span className="record-dot" aria-hidden="true" />
      </button>
      {open && (
        <div ref={menuRef} popover="manual" className="panel-popover panel-share-popover" role="dialog" aria-label="Record video">
          <span className="popover-heading">Record video</span>
          {RECORDING_LAYERS.map((layer) => (
            <label key={layer} className="pop-row pop-toggle">
              <span className="pop-row-main">{RECORDING_LAYER_LABELS[layer]}</span>
              <input type="checkbox" className="switch-input" checked={layers.has(layer)} onChange={() => toggle(layer)} />
              <span className="switch" />
            </label>
          ))}
          <div className="record-actions">
            <button type="button" className="btn sm primary" disabled={layers.size === 0} onClick={() => void start()}>
              Start recording
            </button>
            {note?.ok === true && (
              <button type="button" className="btn sm" onClick={() => void window.ghosthands.recordingShow()}>
                Show in folder
              </button>
            )}
          </div>
          <p className={note?.ok === false ? "pop-share-desc error-text" : "pop-share-desc"} role="status">
            {note?.text ?? "Each choice becomes its own file in Videos, Ghosthands. Video only, without sound."}
          </p>
        </div>
      )}
    </div>
  );
}
