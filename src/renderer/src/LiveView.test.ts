import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveView } from "./LiveView";

describe("the live view", () => {
  it("says the device the agent uses shows there, not only a phone, and takes no input", () => {
    const html = renderToStaticMarkup(createElement(LiveView));
    expect(html).toContain("The device the agent uses shows here.");
    expect(html).not.toContain("phone's screen");
    expect(html).toMatch(/<main[^>]*\binert\b/);
  });
});
