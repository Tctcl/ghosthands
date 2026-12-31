import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionPrompt } from "../shared/agents.js";
import { QuestionWindow } from "./question-window.js";

const asks = (id: string, serial = "own"): AgentsEvent => ({ kind: "permission", prompt: { id, serial } as PermissionPrompt });
const done = (id: string): AgentsEvent => ({ kind: "permissionDone", id }) as AgentsEvent;

function setup() {
  const app = { inFront: false };
  const show = vi.fn<() => void>();
  const hide = vi.fn<() => void>();
  const window = new QuestionWindow({ outside: ({ serial }) => serial === "own", appInFront: () => app.inFront, show, hide });
  return { window, app, show, hide };
}

describe("QuestionWindow", () => {
  it("comes up once and stays until every question is answered", () => {
    const { window, show, hide } = setup();
    window.handle(asks("a"));
    window.handle(asks("b"));
    expect(show).toHaveBeenCalledTimes(1);
    expect(window.waiting().map(({ id }) => id)).toEqual(["a", "b"]);
    window.handle(done("a"));
    expect(hide).not.toHaveBeenCalled();
    window.handle(done("b"));
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it("leaves questions about phones and other panels to the full app", () => {
    const { window, show } = setup();
    window.handle(asks("a", "PIXEL"));
    expect(show).not.toHaveBeenCalled();
    expect(window.waiting()).toEqual([]);
  });

  it("goes away while the full app is in front and comes back when it isn't", () => {
    const { window, app, show, hide } = setup();
    app.inFront = true;
    window.handle(asks("a"));
    expect(show).not.toHaveBeenCalled();
    app.inFront = false;
    window.refresh();
    expect(show).toHaveBeenCalledTimes(1);
    app.inFront = true;
    window.refresh();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
