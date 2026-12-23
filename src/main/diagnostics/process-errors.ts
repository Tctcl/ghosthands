import { RepeatLimiter } from "./rate-limit.js";

export type ProcessErrorKind = "uncaughtException" | "unhandledRejection";

export interface ProcessErrorOutcome {
  /** The redacted-ready log message, or undefined when this repeat is suppressed. */
  readonly log: string | undefined;
  readonly showNotice: boolean;
  readonly keepRunning: boolean;
  /** How many identical errors were suppressed since the previous log line. */
  readonly suppressed: number;
}

export const PROCESS_ERROR_REPEAT_WINDOW_MS = 10_000;

function errorRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

function errorCode(value: unknown): string | undefined {
  const record = errorRecord(value);
  const code = record?.["code"];
  return typeof code === "string" ? code : undefined;
}

/** Formats an error with its stack for the app log. */
export function formatProcessError(error: unknown): string {
  if (error instanceof Error) {
    return error.stack !== undefined && error.stack !== "" ? error.stack : `${error.name}: ${error.message}`;
  }
  if (typeof error === "string") return error;
  if (error === undefined) return "undefined";
  const record = errorRecord(error);
  if (record !== undefined) {
    const stack = record["stack"];
    if (typeof stack === "string" && stack !== "") return stack;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

/** A stable key for grouping repeated copies of the same error. */
export function processErrorSignature(kind: ProcessErrorKind, error: unknown): string {
  if (error instanceof Error) {
    const code = errorCode(error);
    return `${kind}:${error.name}:${code ?? ""}:${error.message.slice(0, 240)}`;
  }
  const record = errorRecord(error);
  if (record !== undefined) {
    const message = record["message"];
    const name = record["name"];
    const code = record["code"];
    return `${kind}:${typeof name === "string" ? name : ""}:${typeof code === "string" ? code : ""}:${
      typeof message === "string" ? message.slice(0, 240) : formatProcessError(error).slice(0, 240)
    }`;
  }
  return `${kind}:${String(error).slice(0, 240)}`;
}

/** Out-of-memory style failures are not safe to continue after. */
export function isFatalProcessError(error: unknown): boolean {
  const code = errorCode(error);
  if (code === "ERR_OUT_OF_MEMORY" || code === "ERR_WORKER_OUT_OF_MEMORY") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /out of memory|allocation failed|v8 heap/i.test(message);
}

/**
 * Logs uncaught exceptions and unhandled rejections at most once per 10 s for
 * the same error, carrying a count of suppressed repeats into the next line.
 */
export class ProcessErrorGuard {
  private readonly limiter: RepeatLimiter;

  constructor(now: () => number = Date.now) {
    this.limiter = new RepeatLimiter(PROCESS_ERROR_REPEAT_WINDOW_MS, now);
  }

  handle(kind: ProcessErrorKind, error: unknown): ProcessErrorOutcome {
    const signature = processErrorSignature(kind, error);
    const decision = this.limiter.check(signature);
    if (!decision.allowed) {
      return { log: undefined, showNotice: false, keepRunning: !(kind === "uncaughtException" && isFatalProcessError(error)), suppressed: decision.suppressed };
    }
    const label = kind === "uncaughtException" ? "Uncaught exception" : "Unhandled rejection";
    const repeat =
      decision.suppressed > 0
        ? ` (repeated ${decision.suppressed} more time${decision.suppressed === 1 ? "" : "s"} since the last one)`
        : "";
    const log = `${label}: ${formatProcessError(error)}${repeat}`;
    return {
      log,
      showNotice: true,
      keepRunning: !(kind === "uncaughtException" && isFatalProcessError(error)),
      suppressed: decision.suppressed,
    };
  }
}
