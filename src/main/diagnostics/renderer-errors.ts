import { z } from "zod";
import {
  RENDERER_ERROR_MAX_BYTES,
  RENDERER_ERROR_MAX_COMPONENT_STACK,
  RENDERER_ERROR_MAX_LABEL,
  RENDERER_ERROR_MAX_MESSAGE,
  RENDERER_ERROR_MAX_SCOPE,
  RENDERER_ERROR_MAX_STACK,
  type RendererErrorReport,
} from "../../shared/diagnostics.js";
import { RepeatLimiter, WindowLimiter } from "./rate-limit.js";

export const rendererErrorReportSchema: z.ZodType<RendererErrorReport> = z
  .object({
    source: z.enum(["window", "unhandledrejection", "react-boundary"]),
    message: z.string().min(1).max(RENDERER_ERROR_MAX_MESSAGE),
    stack: z.string().max(RENDERER_ERROR_MAX_STACK).optional(),
    componentStack: z.string().max(RENDERER_ERROR_MAX_COMPONENT_STACK).optional(),
    scope: z.string().max(RENDERER_ERROR_MAX_SCOPE).optional(),
    label: z.string().max(RENDERER_ERROR_MAX_LABEL).optional(),
  })
  .strict();

export const RENDERER_ERROR_RATE_LIMIT = 20;
export const RENDERER_ERROR_RATE_WINDOW_MS = 10_000;

export interface RendererErrorSinkOptions {
  readonly log: (message: string) => void;
  readonly now?: (() => number) | undefined;
  readonly maxBytes?: number;
}

/**
 * Validates, size-limits and rate-limits renderer error reports before they
 * reach the app log. One validated IPC path for window errors, unhandled
 * rejections and React error boundaries.
 */
export class RendererErrorSink {
  private readonly maxBytes: number;
  private readonly perSignature: RepeatLimiter;
  private readonly global: WindowLimiter;

  constructor(private readonly options: RendererErrorSinkOptions) {
    const now = options.now ?? Date.now;
    this.maxBytes = options.maxBytes ?? RENDERER_ERROR_MAX_BYTES;
    this.perSignature = new RepeatLimiter(RENDERER_ERROR_RATE_WINDOW_MS, now);
    this.global = new WindowLimiter(RENDERER_ERROR_RATE_LIMIT, RENDERER_ERROR_RATE_WINDOW_MS, now);
  }

  receive(raw: unknown): boolean {
    let size: number;
    try {
      const serialized = JSON.stringify(raw ?? null);
      size = new TextEncoder().encode(serialized).length;
    } catch {
      return false;
    }
    if (size > this.maxBytes) return false;
    const parsed = rendererErrorReportSchema.safeParse(raw);
    if (!parsed.success) return false;
    const report = parsed.data;
    const signature = `${report.source}:${report.scope ?? ""}:${report.message.slice(0, 160)}`;
    const globalDecision = this.global.check("renderer");
    if (!globalDecision.allowed) return false;
    const signatureDecision = this.perSignature.check(signature);
    if (!signatureDecision.allowed) return false;

    const parts: string[] = [];
    parts.push(`Renderer error (${report.source}${report.scope === undefined ? "" : `, ${report.scope}`}): ${report.message}`);
    if (report.label !== undefined) parts.push(`where: ${report.label}`);
    if (report.stack !== undefined) parts.push(`stack:\n${report.stack}`);
    if (report.componentStack !== undefined) parts.push(`component stack:\n${report.componentStack}`);
    const suppressed = globalDecision.suppressed + signatureDecision.suppressed;
    if (suppressed > 0) parts.push(`(${suppressed} similar report${suppressed === 1 ? "" : "s"} suppressed since the last one)`);
    try {
      this.options.log(parts.join("\n"));
    } catch {
      return false;
    }
    return true;
  }
}
