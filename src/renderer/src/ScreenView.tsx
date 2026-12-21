import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import {
  macroKeyFromCode,
  pointToNormalized,
  type MacroKey,
  type MacroKeyModifiers,
  type MacroStep,
} from "../../shared/macros.js";
import {
  AndroidKey,
  MAIN_DISPLAY,
  toVideoPosition,
  type BroadcastInput,
  type ScreenInput,
} from "../../shared/screen.js";
import { AgentCursors } from "./AgentCursors";
import { forget, markDrawn } from "./capture";
import { GameOverlay, type ScreenGameProps } from "./GameOverlay";

export type ScreenStatus =
  | { readonly state: "starting" }
  | { readonly state: "running" }
  | { readonly state: "stopped" }
  | { readonly state: "error"; readonly message: string };

/** Browser keys that map to an Android key instead of typed text. */
const KEY_MAP: Readonly<Record<string, number>> = {
  Enter: AndroidKey.enter,
  Backspace: AndroidKey.del,
  Delete: AndroidKey.forwardDel,
  Tab: AndroidKey.tab,
  Escape: AndroidKey.escape,
  ArrowUp: AndroidKey.dpadUp,
  ArrowDown: AndroidKey.dpadDown,
  ArrowLeft: AndroidKey.dpadLeft,
  ArrowRight: AndroidKey.dpadRight,
  Home: AndroidKey.moveHome,
  End: AndroidKey.moveEnd,
  PageUp: AndroidKey.pageUp,
  PageDown: AndroidKey.pageDown,
};

/**
 * Ctrl (or Cmd) shortcuts: V pastes the PC clipboard on the phone, C and X copy or cut the
 * phone's selection to the PC, and other letters go to the phone as Ctrl+letter (Ctrl+A, Ctrl+Z).
 */
function ctrlShortcut(key: string): ScreenInput | undefined {
  const letter = key.toLowerCase();
  if (letter === "v") return { kind: "clipboard", action: "paste" };
  if (letter === "c") return { kind: "clipboard", action: "copy" };
  if (letter === "x") return { kind: "clipboard", action: "cut" };
  if (/^[a-z]$/.test(letter)) return { kind: "key", keycode: AndroidKey.a + letter.charCodeAt(0) - 97, ctrl: true };
  return undefined;
}

function keyModifiers(alt: boolean, ctrl: boolean, shift: boolean): MacroKeyModifiers | undefined {
  if (!alt && !ctrl && !shift) return undefined;
  return {
    ...(alt ? { alt: true } : {}),
    ...(ctrl ? { ctrl: true } : {}),
    ...(shift ? { shift: true } : {}),
  };
}

/** Wheel delta in pixels to scroll notches, within the protocol's -16..16. */
function scrollSteps(delta: number): number {
  return Math.max(-16, Math.min(16, -delta / 100));
}

export interface ScreenRecordControl {
  readonly active: boolean;
  readonly onStep: (step: MacroStep) => void;
}

/** Grid broadcast input: taps, keys and text are sent to every selected screen. */
export interface ScreenBroadcastControl {
  readonly active: boolean;
  readonly onInput: (input: BroadcastInput) => void;
}

/** A device's main screen or one room display, live, with touch, scroll and keyboard input from the user. */
export function ScreenView({
  serial,
  display = MAIN_DISPLAY,
  name,
  record,
  onStatus,
  game,
  broadcast,
  uhidKeyboard = false,
  onUserInput,
  keepSessionOnUnmount = false,
}: {
  serial: string;
  display?: string;
  name: string;
  record?: ScreenRecordControl;
  onStatus?: (status: ScreenStatus) => void;
  game?: ScreenGameProps;
  broadcast?: ScreenBroadcastControl;
  /** Sends keys through scrcpy's UHID keyboard, which also works on the lock screen and with Alt shortcuts. */
  uhidKeyboard?: boolean;
  /** Called whenever the user touches, scrolls or types on this screen. */
  onUserInput?: () => void;
  /** For a pop-out window: closing it leaves the main window's session running. */
  keepSessionOnUnmount?: boolean;
}) {
  // Each attempt is a fresh stream: retrying remounts LiveScreen.
  const [attempt, setAttempt] = useState(0);
  return (
    <LiveScreen
      key={attempt}
      serial={serial}
      display={display}
      name={name}
      onRetry={() => setAttempt((n) => n + 1)}
      uhidKeyboard={uhidKeyboard}
      keepSessionOnUnmount={keepSessionOnUnmount}
      {...(record === undefined ? {} : { record })}
      {...(onStatus === undefined ? {} : { onStatus })}
      {...(game === undefined ? {} : { game })}
      {...(broadcast === undefined ? {} : { broadcast })}
      {...(onUserInput === undefined ? {} : { onUserInput })}
    />
  );
}

function LiveScreen({
  serial,
  display,
  name,
  onRetry,
  record,
  onStatus,
  game,
  broadcast,
  uhidKeyboard,
  onUserInput,
  keepSessionOnUnmount,
}: {
  serial: string;
  display: string;
  name: string;
  onRetry: () => void;
  record?: ScreenRecordControl;
  onStatus?: (status: ScreenStatus) => void;
  game?: ScreenGameProps;
  broadcast?: ScreenBroadcastControl;
  uhidKeyboard: boolean;
  onUserInput?: () => void;
  keepSessionOnUnmount: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef<{ width: number; height: number } | undefined>(undefined);
  const pressedRef = useRef(false);
  const gestureRef = useRef<{ x: number; y: number; at: number } | undefined>(undefined);
  const [status, setStatus] = useState<ScreenStatus>({ state: "starting" });

  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  useEffect(() => {
    let decoder: VideoDecoder | undefined;
    let waitingForKey = true;

    const draw = (frame: VideoFrame) => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (canvas !== null && canvas !== undefined && context !== null && context !== undefined) {
        if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
          canvas.width = frame.displayWidth;
          canvas.height = frame.displayHeight;
        }
        context.drawImage(frame, 0, 0, canvas.width, canvas.height);
        markDrawn(serial, canvas, display);
      }
      frame.close();
    };

    const unsubscribe = window.ghosthands.onScreenEvent((event) => {
      if (event.serial !== serial || event.display !== display) return;
      switch (event.kind) {
        case "status":
          if (event.status === "error") {
            setStatus({ state: "error", message: event.message ?? "The screen stopped." });
          } else if (event.status === "running" || event.status === "stopped" || event.status === "starting") {
            setStatus({ state: event.status });
          }
          break;
        case "config":
          sizeRef.current = { width: event.width, height: event.height };
          if (decoder !== undefined && decoder.state !== "closed") decoder.close();
          decoder = new VideoDecoder({
            output: draw,
            error: (error) => setStatus({ state: "error", message: `Video decoding failed: ${error.message}` }),
          });
          decoder.configure({ codec: event.codec, optimizeForLatency: true });
          waitingForKey = true;
          break;
        case "frame":
          if (decoder === undefined || decoder.state !== "configured") return;
          if (waitingForKey && !event.key) return;
          waitingForKey = false;
          decoder.decode(new EncodedVideoChunk({ type: event.key ? "key" : "delta", timestamp: event.pts, data: event.data }));
          break;
      }
    });
    void window.ghosthands.startScreen(serial, display);

    const canvasAtMount = canvasRef.current;
    return () => {
      unsubscribe();
      forget(serial, canvasAtMount, display);
      if (!keepSessionOnUnmount) void window.ghosthands.stopScreen(serial, display);
      if (decoder !== undefined && decoder.state !== "closed") decoder.close();
      sizeRef.current = undefined;
    };
  }, [serial, display, keepSessionOnUnmount]);

  const send = (input: ScreenInput) => window.ghosthands.sendInput(serial, input, display);

  const position = (event: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current;
    const size = sizeRef.current;
    if (canvas === null || size === undefined) return undefined;
    return toVideoPosition(event.clientX, event.clientY, canvas.getBoundingClientRect(), size);
  };

  const activeBroadcast = broadcast?.active === true ? broadcast : undefined;

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (game !== undefined) return;
    const at = position(event);
    if (at === undefined || event.button !== 0) return;
    onUserInput?.();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.parentElement?.focus();
    pressedRef.current = true;
    gestureRef.current = { x: at.x, y: at.y, at: Date.now() };
    if (activeBroadcast !== undefined) return;
    send({ kind: "touch", action: "down", ...at });
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (game !== undefined || !pressedRef.current || activeBroadcast !== undefined) return;
    const at = position(event);
    if (at !== undefined) send({ kind: "touch", action: "move", ...at });
  };

  const onPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    if (game !== undefined || !pressedRef.current) return;
    pressedRef.current = false;
    const at = position(event);
    const start = gestureRef.current;
    gestureRef.current = undefined;
    if (activeBroadcast !== undefined) {
      const video = sizeRef.current;
      if (at === undefined || start === undefined || video === undefined) return;
      const from = pointToNormalized({ x: start.x, y: start.y }, video);
      const to = pointToNormalized(at, video);
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      if (distance < 0.02) {
        activeBroadcast.onInput({ kind: "tap", point: from });
      } else {
        const durationMs = Math.min(10_000, Math.max(50, Math.round(Date.now() - start.at)));
        activeBroadcast.onInput({ kind: "swipe", from, to, durationMs });
      }
      return;
    }
    if (at !== undefined) send({ kind: "touch", action: "up", ...at });
    const video = sizeRef.current;
    if (record?.active !== true || at === undefined || start === undefined || video === undefined) return;
    const from = pointToNormalized({ x: start.x, y: start.y }, video);
    const to = pointToNormalized(at, video);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    if (distance < 0.02) {
      record.onStep({ kind: "tap", position: from });
    } else {
      const durationMs = Math.min(10_000, Math.max(50, Math.round(Date.now() - start.at)));
      record.onStep({ kind: "swipe", from, to, durationMs });
    }
  };

  const onWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    if (game !== undefined) return;
    const at = position(event);
    if (at === undefined) return;
    onUserInput?.();
    const dx = scrollSteps(event.deltaX);
    const dy = scrollSteps(event.deltaY);
    if (activeBroadcast !== undefined) {
      const video = sizeRef.current;
      if (video === undefined) return;
      activeBroadcast.onInput({ kind: "scroll", point: pointToNormalized(at, video), dx, dy });
      return;
    }
    send({ kind: "scroll", ...at, dx, dy });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (game !== undefined) return;
    onUserInput?.();
    const keycode = KEY_MAP[event.key];
    if (event.altKey) {
      if (!uhidKeyboard || keycode === undefined) return;
      const macroKey = macroKeyFromCode(keycode);
      if (macroKey === undefined) return;
      const modifiers = keyModifiers(true, event.ctrlKey || event.metaKey, event.shiftKey);
      event.preventDefault();
      if (activeBroadcast !== undefined) {
        activeBroadcast.onInput({ kind: "hidKey", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
      } else {
        send({ kind: "hidKey", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
      }
      if (record?.active === true) {
        record.onStep({ kind: "key", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
      }
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const shortcut = ctrlShortcut(event.key);
      if (shortcut !== undefined) {
        if (activeBroadcast !== undefined && shortcut.kind !== "key") return;
        event.preventDefault();
        if (activeBroadcast !== undefined) {
          if (shortcut.kind === "key") {
            activeBroadcast.onInput({ kind: "key", keycode: shortcut.keycode, ctrl: shortcut.ctrl });
          }
        } else {
          send(shortcut);
        }
      }
      return;
    }
    if (keycode !== undefined) {
      const macroKey = macroKeyFromCode(keycode);
      const modifiers = keyModifiers(false, false, event.shiftKey && uhidKeyboard);
      event.preventDefault();
      if (activeBroadcast !== undefined) {
        if (uhidKeyboard && macroKey !== undefined) {
          activeBroadcast.onInput({ kind: "hidKey", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
        } else {
          activeBroadcast.onInput({ kind: "key", keycode, ctrl: false });
        }
      } else if (uhidKeyboard && macroKey !== undefined) {
        send({ kind: "hidKey", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
      } else {
        send({ kind: "key", keycode, ctrl: false });
      }
      if (record?.active === true && macroKey !== undefined) {
        record.onStep({ kind: "key", key: macroKey, ...(modifiers === undefined ? {} : { modifiers }) });
      }
    } else if (event.key.length === 1) {
      event.preventDefault();
      if (activeBroadcast !== undefined) {
        activeBroadcast.onInput(uhidKeyboard ? { kind: "hidText", text: event.key } : { kind: "text", text: event.key });
      } else {
        send(uhidKeyboard ? { kind: "hidText", text: event.key } : { kind: "text", text: event.key });
      }
      if (record?.active === true) record.onStep({ kind: "type", text: event.key });
    }
  };

  const pressNavKey = (keycode: number, macroKey: MacroKey): void => {
    onUserInput?.();
    if (activeBroadcast !== undefined) {
      activeBroadcast.onInput({ kind: "key", keycode, ctrl: false });
    } else {
      send({ kind: "key", keycode, ctrl: false });
    }
    if (record?.active === true) record.onStep({ kind: "key", key: macroKey });
  };

  return (
    <div className="screen">
      <div
        ref={phoneRef}
        className={game === undefined ? "phone" : "phone game-phone"}
        tabIndex={0}
        role="application"
        aria-label={
          game === undefined
            ? `Screen of ${name}. Click to use it; typing goes to the phone.`
            : `Screen of ${name}. Game controls are active.`
        }
        onKeyDown={onKeyDown}
      >
        <canvas
          ref={canvasRef}
          className={status.state === "running" ? "display" : "display hidden"}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
        />
        {status.state === "running" && game !== undefined && (
          <GameOverlay serial={serial} canvasRef={canvasRef} phoneRef={phoneRef} game={game} />
        )}
        {status.state === "running" && <AgentCursors serial={serial} display={display} canvasRef={canvasRef} />}
        {status.state !== "running" && (
          <div className="screen-status">
            {status.state === "error" ? (
              <>
                <p className="body">{status.message}</p>
                <button type="button" className="button" onClick={onRetry}>
                  Try again
                </button>
              </>
            ) : status.state === "stopped" ? (
              <p className="body muted">The screen stopped.</p>
            ) : (
              <p className="body muted">Connecting to {name}.</p>
            )}
          </div>
        )}
      </div>
      <div className="nav-keys" role="group" aria-label="Android navigation">
        <button type="button" className="button" onClick={() => pressNavKey(AndroidKey.back, "back")}>
          Back
        </button>
        <button type="button" className="button" onClick={() => pressNavKey(AndroidKey.home, "home")}>
          Home
        </button>
        <button type="button" className="button" onClick={() => pressNavKey(AndroidKey.appSwitch, "recents")}>
          Recents
        </button>
      </div>
    </div>
  );
}
