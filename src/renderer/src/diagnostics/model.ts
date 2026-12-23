import { fitRendererErrorReport, type RendererErrorReport, type RendererErrorSource } from "../../../shared/diagnostics.js";

export type BoundaryScope = "app" | "page" | "panel";

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim() === "" ? error.name : error.message;
  }
  if (typeof error === "string") return error.trim() === "" ? "Unknown error" : error;
  if (error === undefined || error === null) return "Unknown error";
  try {
    return String(error);
  } catch {
    return "Unknown error";
  }
}

export function errorStack(error: unknown): string | undefined {
  if (error instanceof Error && error.stack !== undefined && error.stack.trim() !== "") return error.stack;
  return undefined;
}

/** Plain, concrete fallback wording for one scope. */
export function boundaryMessage(scope: BoundaryScope, label: string | undefined): string {
  const name = label === undefined || label.trim() === "" ? undefined : label.trim();
  if (scope === "app") return "Ghosthands stopped working in this window.";
  if (scope === "page") return name === undefined ? "This page stopped working." : `The ${name} stopped working.`;
  return name === undefined ? "This panel stopped working." : `The ${name} panel stopped working.`;
}

/** Text placed in the report's "What happened?" box when the user clicks Report a problem. */
export function boundaryPrefill(scope: BoundaryScope, label: string | undefined): string {
  const message = boundaryMessage(scope, label);
  const other = scope === "panel" ? "Other parts of Ghosthands keep running." : "Try again, or restart Ghosthands if it keeps happening.";
  return `${message} ${other}`;
}

export function buildBoundaryErrorReport(
  error: unknown,
  componentStack: string | undefined,
  scope: BoundaryScope,
  label: string | undefined,
): RendererErrorReport {
  const stack = errorStack(error);
  return fitRendererErrorReport({
    source: "react-boundary",
    message: errorMessage(error),
    ...(stack === undefined ? {} : { stack }),
    ...(componentStack === undefined || componentStack.trim() === ""
      ? {}
      : { componentStack }),
    scope,
    ...(label === undefined || label.trim() === "" ? {} : { label: label.trim() }),
  });
}

export function buildRendererErrorReport(
  source: RendererErrorSource,
  error: unknown,
  label?: string,
): RendererErrorReport {
  const stack = errorStack(error);
  return fitRendererErrorReport({
    source,
    message: errorMessage(error),
    ...(stack === undefined ? {} : { stack }),
    ...(label === undefined || label.trim() === "" ? {} : { label: label.trim() }),
  });
}
