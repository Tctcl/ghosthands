import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WrittenHelper } from "../../../../shared/written-helpers.js";
import { HelperSection } from "./HelperSection";

describe("HelperSection", () => {
  it("shows Allowed by YOLO for a version an agent in YOLO saved", () => {
    const helper: WrittenHelper = {
      scope: "web:example.com",
      allowed: {
        scope: "web:example.com",
        name: "Reader",
        about: "Reads things on this website and reports them.",
        pictures: [],
        code: "function read() { return null; }",
        hash: "a".repeat(64),
        madeBy: "anna",
        date: "2026-12-30",
        allowedBy: "yolo",
      },
    };
    const html = renderToStaticMarkup(createElement(HelperSection, { helper, run: async () => false }));
    expect(html).toContain("Allowed by YOLO.");
    expect(html).toContain("example.com");
  });
});
