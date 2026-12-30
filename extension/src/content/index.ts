import { getRawExtension } from "../web-ext.js";
import { applyCursor, clearCursor } from "./cursor.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlace(value: unknown): value is { readonly x: number; readonly y: number } {
  return (
    isRecord(value) &&
    typeof value.x === "number" &&
    Number.isFinite(value.x) &&
    typeof value.y === "number" &&
    Number.isFinite(value.y)
  );
}

const contentScope = globalThis as typeof globalThis & { ghosthandsContentInstalled?: boolean };

if (contentScope.ghosthandsContentInstalled !== true) {
  contentScope.ghosthandsContentInstalled = true;
  const raw = getRawExtension();

  let lastReported = 0;
  const reportUser = (event: Event): void => {
    if (!event.isTrusted) return;
    const now = Date.now();
    if (now - lastReported < 100) return;
    lastReported = now;
    try {
      const sent = raw.runtime.sendMessage({ ghosthandsInternal: "user" });
      if (sent !== undefined) void Promise.resolve(sent).catch(() => undefined);
    } catch {
      // The extension background may be restarting.
    }
  };

  for (const type of ["pointerdown", "pointerup", "pointermove", "wheel", "keydown", "keyup"] as const) {
    window.addEventListener(type, reportUser, { capture: true, passive: true });
  }

  raw.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isRecord(message) || message.ghosthandsInternal !== "cursor") return undefined;
    if (message.clear === true) {
      clearCursor();
    } else if (isPlace(message.at)) {
      const label = typeof message.label === "string" ? message.label : "";
      const color = typeof message.color === "string" ? message.color : "";
      applyCursor(message.at, label, color);
    } else {
      clearCursor();
    }
    sendResponse({ ok: true });
    return undefined;
  });
}
