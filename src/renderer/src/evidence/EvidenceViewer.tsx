import { useEffect, useRef, useState } from "react";
import type { ActivityEntry } from "../../../shared/agents.js";
import { Icon } from "../Icons";
import { formatEvidenceTime, pictureNavigation } from "./model";
import "./evidence.css";

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly url: string }
  | { readonly kind: "missing"; readonly message: string }
  | { readonly kind: "error"; readonly message: string };

type SaveState =
  | { readonly kind: "idle" }
  | { readonly kind: "saving" }
  | { readonly kind: "saved"; readonly message: string }
  | { readonly kind: "error"; readonly message: string };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One picture from the timeline, with its agent, device and time. Previous and
 * Next move through that agent's pictures. Escape closes it. Saving asks the
 * main process to open the system save dialog.
 */
export function EvidenceViewer({
  entry,
  activity,
  onNavigate,
  onClose,
}: {
  readonly entry: ActivityEntry;
  readonly activity: readonly ActivityEntry[];
  readonly onNavigate: (entry: ActivityEntry) => void;
  readonly onClose: () => void;
}) {
  const id = entry.id;
  // Results carry the picture's id. The viewer stays mounted between pictures, so keyboard
  // focus stays on Previous or Next, and a result for another picture is ignored.
  const [loaded, setLoaded] = useState<{ readonly id: string; readonly state: LoadState }>();
  const [saved, setSaved] = useState<{ readonly id: string; readonly state: SaveState }>();
  const load: LoadState =
    id === undefined
      ? { kind: "missing", message: "This picture is no longer kept." }
      : loaded?.id === id
        ? loaded.state
        : { kind: "loading" };
  const save: SaveState = saved !== undefined && saved.id === id ? saved.state : { kind: "idle" };
  const dialogRef = useRef<HTMLDivElement>(null);
  const navigation = pictureNavigation(activity, entry);

  useEffect(() => {
    if (id === undefined) return;
    const setLoad = (state: LoadState): void => setLoaded({ id, state });
    let cancelled = false;
    let url: string | undefined;
    window.ghosthands.evidencePicture(id).then(
      (result) => {
        if (cancelled) return;
        if (!result.ok) {
          setLoad({ kind: "missing", message: result.error });
          return;
        }
        const buffer = new ArrayBuffer(result.jpeg.byteLength);
        new Uint8Array(buffer).set(result.jpeg);
        const blob = new Blob([buffer], { type: "image/jpeg" });
        url = URL.createObjectURL(blob);
        setLoad({ kind: "ready", url });
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ kind: "error", message: errorText(error) });
      },
    );
    return () => {
      cancelled = true;
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowLeft" && navigation.previous !== undefined) {
        event.preventDefault();
        onNavigate(navigation.previous);
        return;
      }
      if (event.key === "ArrowRight" && navigation.next !== undefined) {
        event.preventDefault();
        onNavigate(navigation.next);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled)"));
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [navigation.previous, navigation.next, onNavigate, onClose]);

  const savePicture = async (): Promise<void> => {
    if (id === undefined) return;
    const setSave = (state: SaveState): void => setSaved({ id, state });
    setSave({ kind: "saving" });
    try {
      const result = await window.ghosthands.saveEvidencePicture(id);
      if (result.ok) {
        setSave({ kind: "saved", message: "Saved the picture." });
      } else if (result.cancelled === true) {
        setSave({ kind: "idle" });
      } else {
        setSave({ kind: "error", message: result.error });
      }
    } catch (error) {
      setSave({ kind: "error", message: errorText(error) });
    }
  };

  const actorColor = `var(--agent-${entry.slot})`;

  return (
    <div
      className="dialog-backdrop evidence-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="dialog evidence-viewer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="evidence-title"
      >
        <div className="evidence-head">
          <div className="evidence-title-row">
            <span className="evidence-swatch" style={{ background: actorColor }} />
            <h2 id="evidence-title" className="heading evidence-title">
              What {entry.agentName} saw
            </h2>
            {entry.verified === true && <span className="chip label">verified</span>}
          </div>
          <button type="button" className="icon-btn" aria-label="Close picture viewer" autoFocus onClick={onClose}>
            <Icon name="x" size="sm" />
          </button>
        </div>
        <p className="small muted evidence-meta">
          <span style={{ color: actorColor }}>{entry.agentName}</span>
          <span aria-hidden="true"> · </span>
          <span>{entry.deviceName}</span>
          <span aria-hidden="true"> · </span>
          <time dateTime={entry.time}>{formatEvidenceTime(entry.time)}</time>
        </p>

        <div className="evidence-stage">
          {load.kind === "loading" && <p className="small muted">Reading the picture.</p>}
          {load.kind === "ready" && (
            <img
              className="evidence-image"
              src={load.url}
              alt={`Screenshot ${entry.agentName} took on ${entry.deviceName}`}
            />
          )}
          {load.kind === "missing" && (
            <p className="body muted evidence-missing" role="status">
              {load.message}
            </p>
          )}
          {load.kind === "error" && (
            <p className="body error-text evidence-missing" role="alert">
              {load.message}
            </p>
          )}
        </div>

        <div className="evidence-foot">
          <div className="evidence-nav">
            <button
              type="button"
              className="btn sm"
              disabled={navigation.previous === undefined}
              onClick={() => {
                if (navigation.previous !== undefined) onNavigate(navigation.previous);
              }}
            >
              Previous
            </button>
            {navigation.total > 0 && (
              <span className="small muted evidence-count" aria-live="polite">
                {navigation.position} of {navigation.total}
              </span>
            )}
            <button
              type="button"
              className="btn sm"
              disabled={navigation.next === undefined}
              onClick={() => {
                if (navigation.next !== undefined) onNavigate(navigation.next);
              }}
            >
              Next
            </button>
          </div>
          <div className="evidence-actions">
            {save.kind === "saved" && (
              <span className="small muted" role="status">
                {save.message}
              </span>
            )}
            {save.kind === "error" && (
              <span className="small error-text" role="alert">
                {save.message}
              </span>
            )}
            <button
              type="button"
              className="btn sm"
              disabled={load.kind !== "ready" || save.kind === "saving"}
              onClick={() => void savePicture()}
            >
              {save.kind === "saving" ? "Saving" : "Save picture"}
            </button>
            <button type="button" className="btn sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
