export type GhosthandsErrorCode =
  | "missing_token"
  | "no_fetch"
  | "unreachable"
  | "unauthorized"
  | "forbidden"
  | "bad_request"
  | "not_found"
  | "method_not_allowed"
  | "permission_pending"
  | "paused"
  | "denied"
  | "held_by_user"
  | "needs_user"
  | "conflict"
  | "server_error"
  | "invalid_response"
  | "http_error";

export interface GhosthandsErrorOptions {
  readonly code: GhosthandsErrorCode;
  readonly status?: number;
  readonly detail?: string;
  readonly cause?: unknown;
}

/** An error from the Ghosthands script API, with a hint for what to do next. */
export class GhosthandsError extends Error {
  override name = "GhosthandsError";
  readonly code: GhosthandsErrorCode;
  readonly status: number | undefined;
  readonly detail: string | undefined;

  constructor(message: string, options: GhosthandsErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.code = options.code;
    this.status = options.status;
    this.detail = options.detail;
  }
}
