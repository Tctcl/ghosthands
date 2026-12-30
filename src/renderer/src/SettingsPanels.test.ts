import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SavedBrowserSessionsView } from "./SettingsPanels";

const baseProps = {
  enabled: true,
  sessions: [],
  confirming: undefined,
  busy: undefined,
  error: undefined,
  onConfirm: () => undefined,
  onDelete: () => undefined,
} as const;

describe("SavedBrowserSessionsView", () => {
  it("is hidden when saved sessions are not enabled", () => {
    const html = renderToStaticMarkup(
      createElement(SavedBrowserSessionsView, { ...baseProps, enabled: false }),
    );
    expect(html).toBe("");
  });

  it("states the number of saved sessions", () => {
    const empty = renderToStaticMarkup(createElement(SavedBrowserSessionsView, { ...baseProps, sessions: [] }));
    expect(empty).toContain("0 sessions");
    const one = renderToStaticMarkup(
      createElement(SavedBrowserSessionsView, { ...baseProps, sessions: [{ name: "work" }] }),
    );
    expect(one).toContain("1 session");
  });

  it("explains saved sessions and how the first one gets created", () => {
    const html = renderToStaticMarkup(createElement(SavedBrowserSessionsView, baseProps));
    expect(html).toContain("Saved browser sessions");
    expect(html).toContain("Browsers that keep their sign-ins for agents. They are separate from your own browser.");
    expect(html).toContain("No saved sessions yet. An agent creates one when it asks for it by name and you allow it.");
  });

  it("lists sessions, says which agent uses one and disables deleting that one", () => {
    const html = renderToStaticMarkup(
      createElement(SavedBrowserSessionsView, {
        ...baseProps,
        sessions: [{ name: "shop" }, { name: "work", usedBy: "claude-code" }],
      }),
    );
    expect(html).toContain("shop");
    expect(html).toContain("work");
    expect(html).toContain("In use by claude-code");
    expect(html.match(/<button[^>]*disabled=""[^>]*>Delete<\/button>/g)).toHaveLength(1);
    expect(html).toContain("<button type=\"button\" class=\"btn xs\">Delete</button>");
  });

  it("asks before deleting and says what gets signed out", () => {
    const html = renderToStaticMarkup(
      createElement(SavedBrowserSessionsView, {
        ...baseProps,
        sessions: [{ name: "work" }],
        confirming: "work",
      }),
    );
    expect(html).toContain("Delete work? Everything signed in there is signed out on this PC.");
    expect(html).toContain("Cancel");
    expect(html).toContain("btn xs danger");
  });

  it("shows errors with role alert", () => {
    const html = renderToStaticMarkup(
      createElement(SavedBrowserSessionsView, {
        ...baseProps,
        error: "The saved session work is in use. Use another one, or wait until it is closed.",
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("The saved session work is in use.");
  });
});
