import { describe, expect, it } from "vitest";
import { panelHeaderMode } from "./panelHeader";

describe("panel header modes", () => {
  it("keeps all parts on roomy panels", () => {
    expect(panelHeaderMode(900)).toBe("full");
    expect(panelHeaderMode(480)).toBe("full");
  });

  it("drops less important parts as the panel narrows", () => {
    expect(panelHeaderMode(479)).toBe("compact");
    expect(panelHeaderMode(360)).toBe("compact");
    expect(panelHeaderMode(359)).toBe("narrow");
    expect(panelHeaderMode(200)).toBe("narrow");
    expect(panelHeaderMode(199)).toBe("minimal");
    expect(panelHeaderMode(120)).toBe("minimal");
    expect(panelHeaderMode(Number.NaN)).toBe("full");
  });
});
