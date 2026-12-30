import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpersYoloSetting } from "./HelpersYoloSetting";

describe("HelpersYoloSetting", () => {
  it("shows the off-by-default switch with its explanation", () => {
    const html = renderToStaticMarkup(createElement(HelpersYoloSetting, { checked: false, disabled: false, onChange: () => undefined }));
    expect(html).toContain("Agents in YOLO may use helpers they wrote without asking");
    expect(html).toContain("A helper can never do more than the agent itself may do, but you haven&#x27;t read its code.");
    expect(html).not.toContain("checked");
  });
});
