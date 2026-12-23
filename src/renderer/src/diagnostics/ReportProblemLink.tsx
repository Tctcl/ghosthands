import { openProblemReport } from "./report.js";

/** A small Report action shown beside a screen or camera error message. */
export function ReportProblemLink({ what }: { readonly what: string }) {
  return (
    <button
      type="button"
      className="link-button diagnostics-report-link"
      onClick={() => openProblemReport(what)}
    >
      Report
    </button>
  );
}
