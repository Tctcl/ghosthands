import { useEffect, useState } from "react";
import { openProblemReport, subscribeProblemReport } from "./report.js";
import { ProblemReportDialog } from "./ProblemReportDialog.js";
import "./diagnostics.css";

interface OpenReport {
  readonly what: string;
  readonly nonce: number;
}

/**
 * App-level notices and the one problem report dialog. It sits outside the
 * app's error boundary so a broken page can still open the report dialog.
 */
export function DiagnosticsHost({ showStartupNotice }: { readonly showStartupNotice: boolean }) {
  const [notice, setNotice] = useState<string | undefined>();
  const [report, setReport] = useState<OpenReport | undefined>();

  useEffect(() => {
    let cancelled = false;
    if (showStartupNotice) {
      void window.ghosthands.diagnosticsStartup().then(
        (state) => {
          if (!cancelled && state.crashedLastTime) setNotice("Ghosthands closed unexpectedly last time.");
        },
        () => undefined,
      );
    }
    const unsubscribeEvents = window.ghosthands.onDiagnosticsEvent((event) => {
      if (event.kind === "notice") setNotice(event.message);
    });
    const unsubscribeReport = subscribeProblemReport((request) => {
      setReport({ what: request.what, nonce: request.nonce });
    });
    return () => {
      cancelled = true;
      unsubscribeEvents();
      unsubscribeReport();
    };
  }, [showStartupNotice]);

  return (
    <>
      {notice !== undefined && (
        <div className="diagnostics-host">
          <div className="notice diagnostics-notice" role="status">
            <p className="small">{notice}</p>
            <div className="diagnostics-notice-actions">
              <button
                type="button"
                className="btn xs primary"
                data-usage="report-problem"
                onClick={() => {
                  const text = notice;
                  setNotice(undefined);
                  openProblemReport(text);
                }}
              >
                Report a problem
              </button>
              <button type="button" className="btn xs ghost" onClick={() => setNotice(undefined)}>
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
      {report !== undefined && (
        <ProblemReportDialog
          key={report.nonce}
          initialWhat={report.what}
          onClose={() => setReport(undefined)}
        />
      )}
    </>
  );
}
