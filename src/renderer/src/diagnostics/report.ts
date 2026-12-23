import { fitRendererErrorReport, type RendererErrorReport } from "../../../shared/diagnostics.js";
import { buildRendererErrorReport } from "./model.js";

export interface ProblemReportRequestState {
  readonly what: string;
  readonly nonce: number;
}

type ReportListener = (request: ProblemReportRequestState) => void;

const listeners = new Set<ReportListener>();
let nextNonce = 1;

/** Opens the problem report dialog from anywhere in the window. */
export function openProblemReport(what: string = ""): void {
  const request: ProblemReportRequestState = { what, nonce: nextNonce };
  nextNonce += 1;
  for (const listener of listeners) listener(request);
}

export function subscribeProblemReport(listener: ReportListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Sends one renderer error report to main through the single validated IPC. */
export function reportRendererError(report: RendererErrorReport): void {
  if (typeof window === "undefined" || window.ghosthands === undefined) return;
  try {
    window.ghosthands.reportRendererError(fitRendererErrorReport(report));
  } catch {
    // The window may be closing; never throw from error reporting.
  }
}

/** Installs window error and unhandled rejection listeners once for this window. */
export function installGlobalErrorHandlers(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("error", (event) => {
    const hasDetail = event.message !== "" || event.error !== null;
    if (!hasDetail) return;
    const error: unknown = event.error ?? new Error(event.message === "" ? "Script error" : event.message);
    const label =
      event.filename === "" ? undefined : `${event.filename}:${event.lineno}:${event.colno}`;
    reportRendererError(buildRendererErrorReport("window", error, label));
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown =
      event.reason === undefined ? new Error("Unhandled promise rejection") : event.reason;
    reportRendererError(buildRendererErrorReport("unhandledrejection", reason));
  });
}
