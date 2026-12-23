import { useEffect, useId, useState } from "react";
import type { ProblemReportRequest } from "../../../shared/diagnostics.js";
import "./diagnostics.css";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type BusyAction = "open" | "save" | "copy";

/**
 * "Report a problem" dialog. Main builds the exact report text; this only
 * shows it, lets the user edit "What happened?", include or exclude the app
 * log, and asks main to open GitHub, save a file or copy.
 */
export function ProblemReportDialog({
  initialWhat,
  onClose,
}: {
  readonly initialWhat: string;
  readonly onClose: () => void;
}) {
  const [what, setWhat] = useState(initialWhat);
  const [includeLog, setIncludeLog] = useState(true);
  const [reportText, setReportText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<BusyAction | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const whatId = useId();
  const reportId = useId();
  const titleId = useId();

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.buildProblemReport({ what: "", includeLog }).then(
      (result) => {
        if (cancelled) return;
        setLoading(false);
        if (result.ok) {
          setReportText(result.text);
          setError(undefined);
        } else {
          setReportText("");
          setError(result.error);
        }
      },
      (cause: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setReportText("");
        setError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [includeLog]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const request = (): ProblemReportRequest => ({ what, includeLog });
  const disabled = loading || busy !== undefined || reportText === "";

  const run = async (action: BusyAction): Promise<void> => {
    setBusy(action);
    setStatus(undefined);
    setError(undefined);
    try {
      if (action === "open") {
        const result = await window.ghosthands.openProblemOnGitHub(request());
        if (result.ok) {
          setStatus(
            result.copied
              ? "The full report was copied to your clipboard. Paste it into the Logs field on GitHub."
              : "The GitHub issue form was opened in your browser.",
          );
        } else {
          setError(result.error);
        }
      } else if (action === "save") {
        const result = await window.ghosthands.saveProblemReport(request());
        if (result.ok) {
          setStatus(`Saved the report to ${result.path}.`);
        } else if (result.cancelled === true) {
          setStatus(undefined);
        } else {
          setError(result.error);
        }
      } else {
        const result = await window.ghosthands.copyProblemReport(request());
        if (result.ok) setStatus("Copied the report to your clipboard.");
        else setError(result.error);
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div
      className="dialog-backdrop diagnostics-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="dialog diagnostics-report-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="heading">
          Report a problem
        </h2>
        <p className="small muted">
          Ghosthands builds this report on your PC. Nothing is sent until you choose Open on GitHub.
        </p>

        <label className="field diagnostics-field" htmlFor={whatId}>
          <span className="small muted">What happened?</span>
          <textarea
            id={whatId}
            className="diagnostics-what"
            rows={4}
            maxLength={10_000}
            value={what}
            placeholder="What you did, what you expected, and what happened instead."
            autoFocus
            onChange={(event) => setWhat(event.currentTarget.value)}
          />
        </label>

        <label className="switch-row diagnostics-include">
          <span className="switch-copy">
            <span className="switch-title">Include the app log</span>
            <span className="switch-sub">The newest 200 app log lines, already redacted.</span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={includeLog}
            onChange={(event) => {
              setLoading(true);
              setIncludeLog(event.currentTarget.checked);
              setStatus(undefined);
            }}
          />
          <span className="switch" />
        </label>

        <p className="small muted">
          The report contains no names, serial numbers or addresses. GitHub issues are public.
        </p>

        <label className="sr-only" htmlFor={reportId}>
          Report text
        </label>
        <textarea
          id={reportId}
          className="diagnostics-report-text code"
          readOnly
          rows={14}
          spellCheck={false}
          value={reportText}
          placeholder={loading ? "Building the report." : ""}
        />

        {error !== undefined && (
          <p className="small error-text" role="alert">
            {error}
          </p>
        )}
        {status !== undefined && (
          <p className="small diagnostics-status" role="status">
            {status}
          </p>
        )}

        <div className="diagnostics-report-actions">
          <button
            type="button"
            className="btn primary"
            disabled={disabled}
            onClick={() => void run("open")}
          >
            {busy === "open" ? "Opening" : "Open on GitHub"}
          </button>
          <button type="button" className="btn" disabled={disabled} onClick={() => void run("save")}>
            {busy === "save" ? "Saving" : "Save as file"}
          </button>
          <button type="button" className="btn" disabled={disabled} onClick={() => void run("copy")}>
            {busy === "copy" ? "Copying" : "Copy"}
          </button>
          <button type="button" className="btn ghost diagnostics-close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
