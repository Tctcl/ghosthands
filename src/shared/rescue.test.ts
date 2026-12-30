import { describe, expect, it } from "vitest";
import { macroSchema } from "./macros.js";
import { keyStepLabel, macroStepInstruction, macroToHtml, macroToMarkdown } from "./rescue.js";

const macro = macroSchema.parse({
  id: "m1",
  name: "Dead screen <rescue> & unlock",
  createdBy: "user",
  steps: [
    { kind: "key", key: "down" },
    { kind: "key", key: "right", modifiers: { alt: true } },
    { kind: "type", text: "1234" },
    { kind: "key", key: "enter", modifiers: { alt: true } },
    { kind: "voice", text: "Hey Google, open developer options" },
    { kind: "checkpoint", text: "Developer options" },
    { kind: "wait", ms: 500 },
  ],
});

describe("rescue instructions", () => {
  it("labels keys with modifiers for TalkBack shortcuts", () => {
    expect(keyStepLabel("right", { alt: true })).toBe("Alt+Right arrow");
    expect(keyStepLabel("enter", { ctrl: true, alt: true, shift: true })).toBe("Ctrl+Alt+Shift+Enter");
    expect(keyStepLabel("back")).toBe("Back");
    expect(macroStepInstruction({ kind: "voice", text: "Hey Google" })).toBe('Say out loud: "Hey Google"');
    expect(macroStepInstruction({ kind: "checkpoint", text: "Developer options" })).toBe(
      'Check: the phone shows or says "Developer options".',
    );
  });

  it("uses Click and page words for browsers and programs, keeping phones exact", () => {
    expect(macroStepInstruction({ kind: "tap", target: { role: "link", name: "Deals" } }, "browser")).toBe(
      'Click "Deals".',
    );
    expect(macroStepInstruction({ kind: "tap", target: { role: "link", name: "Deals" } }, "desktop")).toBe(
      'Click "Deals".',
    );
    expect(macroStepInstruction({ kind: "tap", target: { role: "link", name: "Deals" } })).toBe('Tap "Deals".');
    expect(macroStepInstruction({ kind: "checkpoint", text: "Done" }, "browser")).toBe(
      'Check: the page shows "Done".',
    );
    expect(macroStepInstruction({ kind: "assert", text: "Saved" }, "desktop")).toBe(
      'Check that the program shows "Saved".',
    );
    expect(macroStepInstruction({ kind: "assert", target: { role: "button", name: "Save" } }, "browser")).toBe(
      'Check that "Save" is on the page.',
    );
    expect(macroStepInstruction({ kind: "assert", target: { role: "button", name: "Save" } })).toBe(
      'Check that "Save" is on screen.',
    );
    expect(macroStepInstruction({ kind: "wait", ms: 500 })).toBe("Wait 500 ms.");
  });

  it("exports Markdown with numbered steps for typing on the dead phone", () => {
    const markdown = macroToMarkdown(macro);
    expect(markdown).toContain("# Dead screen <rescue> & unlock");
    expect(markdown).toContain("1. Press Down arrow.");
    expect(markdown).toContain("2. Press Alt+Right arrow.");
    expect(markdown).toContain("3. Type: 1234");
    expect(markdown).toContain("5. Say out loud: \"Hey Google, open developer options\"");
    expect(markdown).toContain("6. Check: the phone shows or says \"Developer options\".");
    expect(markdown).not.toContain("!");
  });

  it("exports escaped printable HTML", () => {
    const html = macroToHtml(macro);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Dead screen &lt;rescue&gt; &amp; unlock");
    expect(html).toContain("<li>Press Alt+Right arrow.</li>");
    expect(html).not.toContain("<rescue>");
  });
});
