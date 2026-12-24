import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { fitContain, type Size } from "../../shared/geometry.js";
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
  toVideoVector,
  type BroadcastInput,
  type QuarterTurn,
  type ScreenInput,
} from "../../shared/screen.js";
import { AgentCursors } from "./AgentCursors";
import { ReportProblemLink } from "./diagnostics/ReportProblemLink";
import { forget, markDrawn } from "./capture";
import { GameOverlay, type ScreenGameProps } from "./GameOverlay";
import { screenLifecycle } from "./screenLifecycle";
import { WatchOverlay } from "./WatchOverlay";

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
  turn = 0,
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
  /** Turns only the picture in the window; the phone stays as it is. */
  turn?: QuarterTurn;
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
      onRetry={() => {
        // Remounting alone would keep a session that still runs, and it would send no new video config.
        void window.ghosthands.stopScreen(serial, display);
        setAttempt((n) => n + 1);
      }}
      uhidKeyboard={uhidKeyboard}
      turn={turn}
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
  turn,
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
  turn: QuarterTurn;
  onUserInput?: () => void;
  keepSessionOnUnmount: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const pressedRef = useRef(false);
  const gestureRef = useRef<{ x: number; y: number; at: number } | undefined>(undefined);
  const [status, setStatus] = useState<ScreenStatus>({ state: "starting" });
  const [videoSize, setVideoSize] = useState<Size>();
  const [fitSize, setFitSize] = useState<Size>({ width: 0, height: 0 });
  // A phone whose screen is off sends no video, so the last picture would look frozen.
  const [phoneOff, setPhoneOff] = useState(false);
  // Messages in place of the picture stay upright.
  const rotation: QuarterTurn = status.state === "running" && !phoneOff ? turn : 0;
  const sideways = rotation === 90 || rotation === 270;

  const fallbackVideo: Size = { width: 1080, height: 2400 };
  const content = videoSize ?? fallbackVideo;
  const available = sideways ? { width: fitSize.height, height: fitSize.width } : fitSize;
  const fitted = fitContain(content, available);
  const phoneStyle: CSSProperties & { "--turn-back"?: string } = { width: `${fitted.width}px`, height: `${fitted.height}px`, ...(rotation === 0 ? {} : { rotate: `${rotation}deg`, "--turn-back": `${0 - rotation}deg` }) };

  useLayoutEffect(() => {
    const element = fitRef.current;
    if (element === null) return;
    const measure = (): void => {
      // clientWidth and clientHeight include the padding, which panels keep free for the phone buttons.
      const style = getComputedStyle(element);
      const width = Math.max(0, element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      const height = Math.max(0, element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
      setFitSize((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  useEffect(() => {
    screenLifecycle.acquire(serial, display);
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
        case "power":
          setPhoneOff(!event.on);
          break;
        case "status":
          if (event.status !== "running") setPhoneOff(false);
          if (event.status === "error") {
            setStatus({ state: "error", message: event.message ?? "The screen stopped." });
          } else if (event.status === "running" || event.status === "stopped" || event.status === "starting") {
            setStatus({ state: event.status });
          }
          break;
        case "config":
          setVideoSize({ width: event.width, height: event.height });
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
      if (!keepSessionOnUnmount) {
        screenLifecycle.release(serial, display, (stopSerial, stopDisplay) => {
          void window.ghosthands.stopScreen(stopSerial, stopDisplay);
        });
      }
      if (decoder !== undefined && decoder.state !== "closed") decoder.close();
    };
  }, [serial, display, keepSessionOnUnmount]);

  const send = (input: ScreenInput) => window.ghosthands.sendInput(serial, input, display);

  const position = (event: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current;
    if (canvas === null || videoSize === undefined) return undefined;
    return toVideoPosition(event.clientX, event.clientY, canvas.getBoundingClientRect(), videoSize, rotation);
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
      const video = videoSize;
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
    const video = videoSize;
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
    const wheel = toVideoVector({ x: event.deltaX, y: event.deltaY }, rotation);
    const dx = scrollSteps(wheel.x);
    const dy = scrollSteps(wheel.y);
    if (activeBroadcast !== undefined) {
      const video = videoSize;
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

  const turnScreenOn = (): void => {
    onUserInput?.();
    send({ kind: "key", keycode: AndroidKey.wakeUp, ctrl: false });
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
      <div className="screen-fit" ref={fitRef}>
        <div
          ref={phoneRef}
          className={game === undefined ? "phone" : "phone game-phone"}
          style={phoneStyle}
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
            <GameOverlay serial={serial} canvasRef={canvasRef} phoneRef={phoneRef} game={game} rotation={rotation} />
          )}
          {status.state === "running" && <WatchOverlay serial={serial} display={display} canvasRef={canvasRef} />}
          {status.state === "running" && <AgentCursors serial={serial} display={display} canvasRef={canvasRef} />}
          {status.state === "running" && phoneOff && (
            <div className="screen-off">
              <p className="body">The phone's screen is off.</p>
              <button type="button" className="btn primary" onClick={turnScreenOn}>
                Turn on screen
              </button>
            </div>
          )}
          {status.state !== "running" && (
            <div className="screen-status">
              {status.state === "error" ? (
                <>
                  <p className="body">{status.message}</p>
                  <button type="button" className="button" onClick={onRetry}>
                    Try again
                  </button>
                  <ReportProblemLink what="The screen failed." />
                </>
              ) : status.state === "stopped" ? (
                <p className="body muted">The screen stopped.</p>
              ) : (
                <p className="body muted">Connecting to {name}.</p>
              )}
            </div>
          )}
        </div>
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
