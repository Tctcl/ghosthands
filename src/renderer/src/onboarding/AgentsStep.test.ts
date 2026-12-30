import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentsStep } from "./AgentsStep";

describe("the Agents setup step", () => {
  it("shows the copied MCP address, names the shared token and offers installed agent setup", () => {
    const html = renderToStaticMarkup(
      createElement(AgentsStep, {
        detectedAgents: [{ id: "opencode", name: "OpenCode", installed: true, supported: true }],
      }),
    );
    expect(html).toContain("http://127.0.0.1:47110/mcp");
    expect(html).not.toContain(">127.0.0.1:47110<");
    expect(html).toContain("Shared token");
    expect(html).not.toContain("Token · OpenCode");
    expect(html).not.toContain("Each agent gets its own token");
    expect(html).toContain("This is the shared token.");
    expect(html).toContain("Supported clients");
  });
});
