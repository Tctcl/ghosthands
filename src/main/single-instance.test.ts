import { describe, expect, it } from "vitest";
import { bringMainWindowForward, type RestorableWindow } from "./single-instance.js";

function fakeWindow(options: {
  readonly destroyed?: boolean;
  readonly minimized?: boolean;
  readonly visible?: boolean;
} = {}): RestorableWindow & {
  readonly calls: string[];
} {
  const calls: string[] = [];
  const destroyed = options.destroyed ?? false;
  const minimized = options.minimized ?? false;
  const visible = options.visible ?? true;
  return {
    calls,
    isDestroyed: () => destroyed,
    isMinimized: () => minimized,
    isVisible: () => visible,
    restore: () => calls.push("restore"),
    show: () => calls.push("show"),
    focus: () => calls.push("focus"),
  };
}

describe("single instance", () => {
  it("shows, restores and focuses a hidden minimized main window", () => {
    const window = fakeWindow({ minimized: true, visible: false });
    expect(bringMainWindowForward(window)).toBe(true);
    expect(window.calls).toEqual(["restore", "show", "focus"]);
  });

  it("focuses an already visible main window", () => {
    const window = fakeWindow();
    expect(bringMainWindowForward(window)).toBe(true);
    expect(window.calls).toEqual(["focus"]);
  });

  it("does nothing when there is no live main window", () => {
    const destroyed = fakeWindow({ destroyed: true });
    expect(bringMainWindowForward(undefined)).toBe(false);
    expect(bringMainWindowForward(destroyed)).toBe(false);
    expect(destroyed.calls).toEqual([]);
  });
});
