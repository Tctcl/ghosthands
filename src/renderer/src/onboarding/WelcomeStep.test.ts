import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WelcomeStep } from "./WelcomeStep";

describe("WelcomeStep", () => {
  it("shows one card each for phones, browsers and this computer, and the line about seeing every touch", () => {
    const html = renderToStaticMarkup(createElement(WelcomeStep));
    expect(html).toContain("Phones");
    expect(html).toContain("Browsers");
    expect(html).toContain("This computer");
    expect(html.match(/class="setup-welcome-card"/g)).toHaveLength(3);
    expect(html).toContain("Nothing acts on a device unseen");
    expect(html).toContain("Every tap, key press and command shows on screen while it happens.");
  });
});
