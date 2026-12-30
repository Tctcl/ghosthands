import type { GameMove } from "../../shared/game-play.js";
import type { Size } from "../../shared/geometry.js";
import {
  MACRO_KEYS,
  type MacroKey,
  type MacroKeyModifiers,
  type NormalizedPoint,
} from "../../shared/macros.js";
import type { ListedElement } from "../agents/listed.js";
import { nodeRole } from "../drivers/android/nodes.js";
import type { UiNode } from "../ui-tree.js";
import {
  MacroStepError,
  type MacroDevice,
  type MacroElement,
  type MacroLook,
  type MacroSpecialStep,
  type MacroStepReason,
} from "./device.js";

/** One screen read for the phone macro device, before it is turned into MacroElements. */
export interface PhoneMacroScreen {
  readonly nodes: readonly UiNode[];
  readonly size: Size;
  readonly listed?: readonly ListedElement[] | undefined;
  readonly shot?: Size | undefined;
}

/**
 * The small set of hub operations a phone macro device uses. The hub supplies one tied to the
 * agent, device, display, permission, lock, cursor and log; tests supply a fake.
 */
export interface PhoneMacroBridge {
  readonly serial: string;
  readonly display: string;
  readonly name: string;
  /** Throws when the macro may not go on right now: paused, held or not allowed. */
  check(): void;
  readScreen(signal: AbortSignal): Promise<PhoneMacroScreen | undefined>;
  size(): Size | undefined;
  tap(point: NormalizedPoint, how: "double" | "long" | undefined, signal: AbortSignal): Promise<void>;
  swipe(from: NormalizedPoint, to: NormalizedPoint, durationMs: number, signal: AbortSignal): Promise<void>;
  type(
    text: string,
    signal: AbortSignal,
    options?: { readonly fill?: boolean | undefined },
  ): Promise<void>;
  clear(signal: AbortSignal): Promise<void>;
  press(key: MacroKey, modifiers: MacroKeyModifiers | undefined, signal: AbortSignal): Promise<void>;
  scroll(direction: "up" | "down" | "left" | "right", amount: number, signal: AbortSignal, at?: NormalizedPoint): Promise<void>;
  open(what: string, signal: AbortSignal): Promise<void>;
  speak(text: string, signal: AbortSignal): Promise<void>;
  playGame(packageName: string, moves: readonly GameMove[], signal: AbortSignal): Promise<void>;
  helper(step: Extract<MacroSpecialStep, { kind: "helper" }>, signal: AbortSignal): Promise<void>;
  goal(step: Extract<MacroSpecialStep, { kind: "goal" }>, signal: AbortSignal): Promise<void>;
  goTo(step: Extract<MacroSpecialStep, { kind: "go_to" }>, signal: AbortSignal): Promise<void>;
  photo(step: Extract<MacroSpecialStep, { kind: "photo" }>, signal: AbortSignal): Promise<void>;
}

const MACRO_KEY_SET: ReadonlySet<string> = new Set(MACRO_KEYS);

function isMacroKey(key: string): key is MacroKey {
  return MACRO_KEY_SET.has(key);
}

/** Turns an error from the hub into a macro step error, keeping stop and sent facts. */
export function asMacroStepError(
  error: unknown,
  sent: boolean | "maybe" = false,
  reason?: MacroStepReason,
): MacroStepError {
  if (error instanceof MacroStepError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const stops =
    /paused|held by user|user-only control mode|disconnected in Ghosthands|said no|did not approve|did not allow|nobody answered|skipped/i.test(
      message,
    );
  const mayHaveSent = sent === "maybe" || /may or may not have worked|dropped during this/i.test(message);
  return new MacroStepError(message, mayHaveSent ? "maybe" : sent, stops, reason);
}

function candidateNode(node: UiNode, device: Size): boolean {
  if (!node.visibleToUser) return false;
  const { left, top, right, bottom } = node.bounds;
  const visible = right > left && bottom > top;
  const onScreen = right > 0 && bottom > 0 && left < device.width && top < device.height;
  return visible && onScreen;
}

function normalizedCenter(node: UiNode, device: Size): NormalizedPoint {
  const x = (node.bounds.left + node.bounds.right) / 2 / device.width;
  const y = (node.bounds.top + node.bounds.bottom) / 2 / device.height;
  return {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  };
}

function elementFromNode(node: UiNode, device: Size, ref: number): MacroElement {
  const name = node.text.trim() !== "" ? node.text : node.description;
  return {
    ref,
    role: nodeRole(node),
    name,
    ...(node.password === true ? { secret: true } : {}),
    resourceId: node.resourceId,
    text: node.text,
    desc: node.description,
    className: node.className,
    at: normalizedCenter(node, device),
  };
}

/** The MacroDevice for one phone, built over a hub bridge. */
export function createPhoneDevice(bridge: PhoneMacroBridge): MacroDevice {
  let lookNumber = 0;
  let refNumber = 0;
  let currentState = "";
  const currentElements = new Map<number, MacroElement>();
  const never = new AbortController().signal;

  function assertFresh(look: MacroLook, element: MacroElement): void {
    if (look.state !== currentState || !currentElements.has(element.ref)) {
      throw new MacroStepError("The screen changed before this action. Look at it again.", false, false, "stale");
    }
  }

  function checkSignal(signal: AbortSignal): void {
    if (signal.aborted) throw new MacroStepError("Stopped.", false, true);
  }

  async function call(signal: AbortSignal, work: () => Promise<void>): Promise<void> {
    checkSignal(signal);
    try {
      await work();
    } catch (error) {
      throw asMacroStepError(error);
    }
  }

  async function positionOf(look: MacroLook, element: MacroElement): Promise<NormalizedPoint> {
    assertFresh(look, element);
    const at = element.at;
    if (at === undefined) throw new MacroStepError("This element has no position on the screen.", false, false, "stale");
    return at;
  }

  const device: MacroDevice = {
    kind: "phone",
    name: bridge.name,
    async look(signal: AbortSignal): Promise<MacroLook> {
      return callLook(signal);
    },
    async click(look, element, how, signal): Promise<void> {
      await call(signal, async () => {
        if (how === "right") throw new MacroStepError("Phones have no right click.", false, false, "refused");
        const at = await positionOf(look, element);
        await bridge.tap(at, how === "double" || how === "long" ? how : undefined, signal);
      });
    },
    async fill(look, element, text, signal): Promise<void> {
      await call(signal, async () => {
        const at = await positionOf(look, element);
        await bridge.tap(at, undefined, signal);
        try {
          await bridge.clear(signal);
          await bridge.type(text, signal, { fill: true });
        } catch (error) {
          throw asMacroStepError(error, "maybe");
        }
      });
    },
    async select(): Promise<void> {
      throw new MacroStepError("Phones have no select step. Tap the list and then the entry.", false, false, "refused");
    },
    async press(key, signal): Promise<void> {
      await call(signal, async () => {
        if (!isMacroKey(key)) {
          throw new MacroStepError(
            `Phones don't know the key ${key}. Use one of: ${MACRO_KEYS.join(", ")}.`,
            false,
            false,
            "failed",
          );
        }
        await bridge.press(key, undefined, signal);
      });
    },
    async scroll(direction, amount, signal, at): Promise<void> {
      await call(signal, () => bridge.scroll(direction, amount, signal, at));
    },
    async open(what, signal): Promise<void> {
      await call(signal, () => bridge.open(what, signal));
    },
    async special(step: MacroSpecialStep, signal): Promise<void> {
      await call(signal, async () => {
        switch (step.kind) {
          case "voice":
            await bridge.speak(step.text, signal);
            return;
          case "helper":
            await bridge.helper(step, signal);
            return;
          case "goal":
            await bridge.goal(step, signal);
            return;
          case "go_to":
            await bridge.goTo(step, signal);
            return;
          case "photo":
            await bridge.photo(step, signal);
            return;
        }
      });
    },
    touch: {
      async tap(point, how): Promise<void> {
        await call(never, () => bridge.tap(point, how, never));
      },
      async swipe(from, to, durationMs): Promise<void> {
        await call(never, () => bridge.swipe(from, to, durationMs, never));
      },
      async type(text): Promise<void> {
        await call(never, () => bridge.type(text, never));
      },
      async key(key, modifiers): Promise<void> {
        await call(never, () => bridge.press(key, modifiers, never));
      },
      async game(packageName: string, moves: readonly GameMove[]): Promise<void> {
        await call(never, () => bridge.playGame(packageName, moves, never));
      },
      size(): Size | undefined {
        return bridge.size();
      },
    },
    check(): void {
      try {
        bridge.check();
      } catch (error) {
        throw asMacroStepError(error);
      }
    },
  };

  async function callLook(signal: AbortSignal): Promise<MacroLook> {
    checkSignal(signal);
    try {
      const screen = await bridge.readScreen(signal);
      if (screen === undefined) {
        throw new MacroStepError("The screen's elements could not be read.", false, false, "failed");
      }
      const elements: MacroElement[] = [];
      const byRef = new Map<number, MacroElement>();
      const lines: string[] = [];
      for (const node of screen.nodes) {
        if (!candidateNode(node, screen.size)) continue;
        refNumber += 1;
        const element = elementFromNode(node, screen.size, refNumber);
        elements.push(element);
        byRef.set(element.ref, element);
        const line = [node.text, node.description].filter((part) => part !== "").join(" ");
        if (line !== "") lines.push(line);
      }
      lookNumber += 1;
      currentState = String(lookNumber);
      currentElements.clear();
      for (const [ref, element] of byRef) currentElements.set(ref, element);
      const text = lines.join("\n");
      const scope = screen.nodes.find((node) => node.packageName !== "")?.packageName;
      return {
        state: currentState,
        ...(scope === undefined ? {} : { scope }),
        elements,
        text,
        ...(screen.listed === undefined ? {} : { listed: screen.listed }),
        ...(screen.shot === undefined ? {} : { shot: screen.shot }),
      };
    } catch (error) {
      throw asMacroStepError(error);
    }
  }

  return device;
}
