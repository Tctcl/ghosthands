import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FoldCard } from "./FoldCard";

describe("FoldCard", () => {
  it("is closed by default without a browser triangle and keeps the body out of the page", () => {
    const html = renderToStaticMarkup(
      createElement(FoldCard, { title: "MCP server and supported clients" }, createElement("p", null, "Body text")),
    );
    expect(html).toContain("MCP server and supported clients");
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<summary");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Body text");
    expect(html).toContain("fold-card-chevron");
  });

  it("shows the body when it starts open", () => {
    const html = renderToStaticMarkup(
      createElement(FoldCard, { title: "New in this version", defaultOpen: true }, createElement("p", null, "Body text")),
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("fold-card-chevron is-open");
    expect(html).toContain("Body text");
  });
});
