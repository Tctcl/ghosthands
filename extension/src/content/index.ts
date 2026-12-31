import { CURSOR_FACES, CURSOR_HATS, type CursorFace, type CursorHat, type CursorLook } from "../../../src/shared/cursors.js";
import { getRawExtension } from "../web-ext.js";
import { applyCursor, clearCursor, leaveCursor } from "./cursor.js";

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

function isHat(value: unknown): value is CursorHat {
  return typeof value === "string" && (CURSOR_HATS as readonly string[]).includes(value);
}

function isFace(value: unknown): value is CursorFace {
  return typeof value === "string" && (CURSOR_FACES as readonly string[]).includes(value);
}

function parseLook(value: unknown): CursorLook | undefined {
  if (!isRecord(value) || !isHat(value.hat) || !isFace(value.face)) return undefined;
  return { hat: value.hat, face: value.face };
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

  // A page that comes back with Back must not show where the cursor was then.
  window.addEventListener("pagehide", clearCursor);

  raw.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isRecord(message) || message.ghosthandsInternal !== "cursor") return undefined;
    if (message.clear === true) {
      leaveCursor();
    } else if (isPlace(message.at)) {
      const label = typeof message.label === "string" ? message.label : "";
      const color = typeof message.color === "string" ? message.color : "";
      applyCursor(message.at, label, color, parseLook(message.look), message.still === true);
    } else {
      leaveCursor();
    }
    sendResponse({ ok: true });
    return undefined;
  });
}
