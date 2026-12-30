import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QuestionPrompt } from "../../../shared/questions.js";
import { QuestionCard } from "./QuestionCard";

function prompt(overrides: Partial<QuestionPrompt> = {}): QuestionPrompt {
  return {
    id: "q-1",
    agentName: "claude-code",
    slot: 2,
    question: "Which of these two?",
    allowText: true,
    secret: false,
    ...overrides,
  };
}

describe("QuestionCard", () => {
  it("shows the agent, device and plain question text, never as HTML", () => {
    const html = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({
          deviceName: "Pixel 8",
          question: `Open <img src=x onerror=alert(1)> and <a href="https://example.com">this link</a>`,
        }),
        onAnswer: () => undefined,
      }),
    );
    expect(html).toContain("claude-code");
    expect(html).toContain("Pixel 8");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;a href=&quot;https://example.com&quot;&gt;this link&lt;/a&gt;");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<a href");
    expect(html).toContain("var(--agent-2)");
    expect(html).toContain("question-device-icon");
    expect(html).toContain("Decline");
    expect(html).toContain("Send");
  });

  it("shows a browser and an app with their own kind icon", () => {
    const browser = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({ serial: "browser-1", deviceName: "Browser 1" }),
        onAnswer: () => undefined,
      }),
    );
    const app = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({ serial: "desktop", deviceName: "notepad.exe" }),
        onAnswer: () => undefined,
      }),
    );
    expect(browser).toContain("question-device-icon");
    expect(browser).toContain("viewBox=\"0 0 24 24\"");
    expect(app).toContain("question-device-icon");
    expect(browser).not.toBe(app);
  });

  it("renders choices as buttons and hides the text box unless allow_text is on", () => {
    const html = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({ choices: ["Yes", "No"], allowText: false, question: "Continue?" }),
        onAnswer: () => undefined,
      }),
    );
    expect(html).toContain("Yes");
    expect(html).toContain("No");
    expect(html).toContain("Decline");
    expect(html).not.toContain("<input");
  });

  it("uses a password input and the warning for secret questions", () => {
    const html = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({ secret: true, question: "Enter the login code", allowText: true }),
        onAnswer: () => undefined,
      }),
    );
    expect(html).toContain('type="password"');
    expect(html).toContain("Only share this if you started this task.");
  });

  it("never steals keyboard focus on mount", () => {
    const html = renderToStaticMarkup(
      createElement(QuestionCard, {
        question: prompt({ allowText: true }),
        onAnswer: () => undefined,
      }),
    );
    expect(html.toLowerCase()).not.toContain("autofocus");
  });
});
