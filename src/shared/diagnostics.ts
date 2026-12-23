/** Shared types for diagnostics: renderer errors, notices and problem report IPC. */

export type RendererErrorSource = "window" | "unhandledrejection" | "react-boundary";

export interface RendererErrorReport {
  readonly source: RendererErrorSource;
  readonly message: string;
  readonly stack?: string | undefined;
  readonly componentStack?: string | undefined;
  readonly scope?: string | undefined;
  readonly label?: string | undefined;
}

/** Hard limit for one renderer error payload sent to the main process. */
export const RENDERER_ERROR_MAX_BYTES = 8 * 1024;
export const RENDERER_ERROR_MAX_MESSAGE = 2000;
export const RENDERER_ERROR_MAX_STACK = 6000;
export const RENDERER_ERROR_MAX_COMPONENT_STACK = 2000;
export const RENDERER_ERROR_MAX_SCOPE = 80;
export const RENDERER_ERROR_MAX_LABEL = 120;

const encoder = new TextEncoder();

function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/** Cuts text to at most maxBytes UTF-8 bytes without splitting a character. */
export function cutUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (utf8Bytes(text) <= maxBytes) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8Bytes(text.slice(0, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return text.slice(0, low);
}

function optionalTrimmed(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = value.trim();
  if (cleaned === "") return undefined;
  return cutUtf8(cleaned, max);
}

/**
 * Fits one renderer error report inside the 8 KB IPC limit. Used before sending
 * so a long stack trace is trimmed instead of being dropped by main.
 */
export function fitRendererErrorReport(input: RendererErrorReport): RendererErrorReport {
  const message = cutUtf8(input.message.trim() === "" ? "Unknown error" : input.message.trim(), RENDERER_ERROR_MAX_MESSAGE);
  const stack = optionalTrimmed(input.stack, RENDERER_ERROR_MAX_STACK);
  const componentStack = optionalTrimmed(input.componentStack, RENDERER_ERROR_MAX_COMPONENT_STACK);
  const scope = optionalTrimmed(input.scope, RENDERER_ERROR_MAX_SCOPE);
  const label = optionalTrimmed(input.label, RENDERER_ERROR_MAX_LABEL);
  const make = (
    values: {
      readonly message: string;
      readonly stack?: string;
      readonly componentStack?: string;
      readonly scope?: string;
      readonly label?: string;
    },
  ): RendererErrorReport => ({
    source: input.source,
    message: values.message,
    ...(values.stack === undefined ? {} : { stack: values.stack }),
    ...(values.componentStack === undefined ? {} : { componentStack: values.componentStack }),
    ...(values.scope === undefined ? {} : { scope: values.scope }),
    ...(values.label === undefined ? {} : { label: values.label }),
  });
  let report = make({
    message,
    ...(stack === undefined ? {} : { stack }),
    ...(componentStack === undefined ? {} : { componentStack }),
    ...(scope === undefined ? {} : { scope }),
    ...(label === undefined ? {} : { label }),
  });
  if (utf8Bytes(JSON.stringify(report)) <= RENDERER_ERROR_MAX_BYTES) return report;

  // Trim the longest free-form strings until the serialized report fits.
  let trimmedMessage = message;
  let trimmedStack = stack;
  let trimmedComponent = componentStack;
  let trimmedScope = scope;
  let trimmedLabel = label;
  for (let index = 0; index < 64; index++) {
    const size = utf8Bytes(JSON.stringify(report));
    if (size <= RENDERER_ERROR_MAX_BYTES) break;
    const excess = size - RENDERER_ERROR_MAX_BYTES;
    if (trimmedStack !== undefined && trimmedStack.length > 0) {
      trimmedStack = cutUtf8(trimmedStack, Math.max(0, utf8Bytes(trimmedStack) - excess - 16));
    } else if (trimmedComponent !== undefined && trimmedComponent.length > 0) {
      trimmedComponent = cutUtf8(trimmedComponent, Math.max(0, utf8Bytes(trimmedComponent) - excess - 16));
    } else if (trimmedMessage.length > 0) {
      trimmedMessage = cutUtf8(trimmedMessage, Math.max(0, utf8Bytes(trimmedMessage) - excess - 16));
    } else if (trimmedLabel !== undefined && trimmedLabel.length > 0) {
      trimmedLabel = cutUtf8(trimmedLabel, Math.max(0, utf8Bytes(trimmedLabel) - excess - 16));
    } else if (trimmedScope !== undefined && trimmedScope.length > 0) {
      trimmedScope = cutUtf8(trimmedScope, Math.max(0, utf8Bytes(trimmedScope) - excess - 16));
    } else {
      break;
    }
    report = make({
      message: trimmedMessage,
      ...(trimmedStack === undefined || trimmedStack === "" ? {} : { stack: trimmedStack }),
      ...(trimmedComponent === undefined || trimmedComponent === "" ? {} : { componentStack: trimmedComponent }),
      ...(trimmedScope === undefined || trimmedScope === "" ? {} : { scope: trimmedScope }),
      ...(trimmedLabel === undefined || trimmedLabel === "" ? {} : { label: trimmedLabel }),
    });
  }
  return report;
}

/** A selectable notice kind, so the renderer knows what to show. */
export interface DiagnosticsNotice {
  readonly kind: "notice";
  readonly message: string;
}

export type DiagnosticsEvent = DiagnosticsNotice;

export interface DiagnosticsStartup {
  readonly crashedLastTime: boolean;
}

export interface ProblemReportRequest {
  readonly what: string;
  readonly includeLog: boolean;
}

export type ProblemReportResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly error: string };

export type ProblemReportOpenResult =
  | { readonly ok: true; readonly copied: boolean }
  | { readonly ok: false; readonly error: string };

export type ProblemReportSaveResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };

export type ProblemReportCopyResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type OpenLogFolderResult = { readonly ok: true } | { readonly ok: false; readonly error: string };
