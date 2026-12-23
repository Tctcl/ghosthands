import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorBoundary, ErrorFallback } from "./ErrorBoundary";

describe("ErrorBoundary", () => {
  it("turns a thrown error into a plain fallback with Try again and Report a problem", () => {
    const html = renderToStaticMarkup(
      createElement(ErrorFallback, {
        scope: "panel",
        label: "camera",
        onRetry: () => undefined,
      }),
    );
    expect(html).toContain("The camera panel stopped working.");
    expect(html).toContain("Try again");
    expect(html).toContain("Report a problem");
    expect(html).not.toContain("stack");
  });

  it("stores the error for the fallback and reports through the bridge without throwing", () => {
    const state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
    expect(state.error?.message).toBe("boom");
    const boundary = new ErrorBoundary({ scope: "page", label: "settings", children: null });
    expect(boundary.props.scope).toBe("page");
    expect(() => {
      boundary.componentDidCatch(new Error("boom"), {
        componentStack: " at SettingsPage",
      } as never);
    }).not.toThrow();
  });
});
