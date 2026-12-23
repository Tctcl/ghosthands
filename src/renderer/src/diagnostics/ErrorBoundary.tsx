import { Component, type ErrorInfo, type ReactNode } from "react";
import { boundaryMessage, boundaryPrefill, buildBoundaryErrorReport, type BoundaryScope } from "./model.js";
import { openProblemReport, reportRendererError } from "./report.js";
import "./diagnostics.css";

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
  readonly scope: BoundaryScope;
  readonly label?: string | undefined;
}

interface ErrorBoundaryState {
  readonly error: Error | undefined;
}

/** Plain fallback shown in place of a failed page or panel. */
export function ErrorFallback({
  scope,
  label,
  onRetry,
}: {
  readonly scope: BoundaryScope;
  readonly label?: string | undefined;
  readonly onRetry: () => void;
}) {
  return (
    <div className="diagnostics-fallback" role="alert">
      <p className="body">{boundaryMessage(scope, label)}</p>
      <div className="diagnostics-fallback-actions">
        <button type="button" className="btn primary sm" onClick={onRetry}>
          Try again
        </button>
        <button
          type="button"
          className="btn sm"
          onClick={() => openProblemReport(boundaryPrefill(scope, label))}
        >
          Report a problem
        </button>
      </div>
    </div>
  );
}

/**
 * Catches render and lifecycle errors in its children, reports them through
 * the single validated IPC and keeps the rest of the window usable.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: undefined };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const report = buildBoundaryErrorReport(error, info.componentStack ?? undefined, this.props.scope, this.props.label);
    reportRendererError(report);
  }

  override render() {
    if (this.state.error !== undefined) {
      return (
        <ErrorFallback
          scope={this.props.scope}
          label={this.props.label}
          onRetry={() => this.setState({ error: undefined })}
        />
      );
    }
    return this.props.children;
  }
}
