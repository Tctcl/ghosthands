import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type RefObject, type WheelEvent } from "react";
import type { BrowserInput } from "../../../shared/browsers.js";
import { keyInput, modifiersOf, pagePoint } from "./inputEvents";

/**
 * Lies over the picture of a page and passes on the user's mouse and keyboard. The text field in it is never seen:
 * it only holds the keyboard, because letters that take several keys are only put together in a field.
 */
export function PageInput({ id, name, canvasRef }: { id: string; name: string; canvasRef: RefObject<HTMLCanvasElement | null> }) {
  const keysRef = useRef<HTMLTextAreaElement>(null);
  const moveRef = useRef<{ frame: number; input: BrowserInput | undefined }>({ frame: 0, input: undefined });
  const send = (input: BrowserInput): void => window.ghosthands.browserInput(id, input);

  useEffect(() => {
    const move = moveRef.current;
    return () => cancelAnimationFrame(move.frame);
  }, []);

  const pointAt = (event: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current;
    return canvas === null ? undefined : pagePoint(event, canvas.getBoundingClientRect(), canvas);
  };

  /** The last move goes out before a press, so the order stays. */
  const flush = (): void => {
    const move = moveRef.current;
    cancelAnimationFrame(move.frame);
    move.frame = 0;
    if (move.input !== undefined) send(move.input);
    move.input = undefined;
  };

  const press = (event: MouseEvent, action: "down" | "up"): void => {
    const at = pointAt(event);
    if (event.button !== 0 || at === undefined) return;
    // The keyboard goes to the hidden field, not to what was clicked.
    event.preventDefault();
    keysRef.current?.focus();
    flush();
    send({ kind: "mouse", action, ...at, clicks: Math.min(3, Math.max(1, event.detail)), modifiers: modifiersOf(event) });
  };

  const onMouseMove = (event: MouseEvent): void => {
    const at = pointAt(event);
    if (at === undefined) return;
    const move = moveRef.current;
    move.input = { kind: "mouse", action: "move", ...at, clicks: 1, modifiers: modifiersOf(event) };
    if (move.frame === 0) move.frame = requestAnimationFrame(flush);
  };

  const onWheel = (event: WheelEvent): void => {
    const at = pointAt(event);
    if (at === undefined) return;
    const limit = (value: number): number => Math.min(10_000, Math.max(-10_000, value));
    send({ kind: "wheel", ...at, dx: limit(event.deltaX), dy: limit(event.deltaY) });
  };

  const onKey = (event: KeyboardEvent, action: "down" | "up"): void => {
    if (event.nativeEvent.isComposing) return;
    // Tab goes to the page, so there has to be another way out for the keyboard.
    if (event.key === "Escape" && event.shiftKey) {
      event.preventDefault();
      if (action === "down") keysRef.current?.closest("section")?.querySelector("button")?.focus();
      return;
    }
    const input = keyInput(event, action);
    if (input === undefined && event.key === "Dead") return;
    event.preventDefault();
    if (input !== undefined) send(input);
  };

  return (
    <div
      className="browser-input"
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onMouseDown={(event) => press(event, "down")}
      onMouseUp={(event) => press(event, "up")}
      onMouseMove={onMouseMove}
      onWheel={onWheel}
    >
      <textarea
        ref={keysRef}
        className="browser-keys"
        aria-label={`Page in ${name}. What you type goes to the page. Shift+Escape leaves it.`}
        autoComplete="off"
        spellCheck={false}
        onKeyDown={(event) => onKey(event, "down")}
        onKeyUp={(event) => onKey(event, "up")}
        onCompositionEnd={(event) => {
          if (event.data !== "") send({ kind: "text", text: event.data });
          event.currentTarget.value = "";
        }}
        onBlur={() => send({ kind: "release" })}
      />
    </div>
  );
}
