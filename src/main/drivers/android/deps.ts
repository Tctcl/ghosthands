import type { Device } from "../../../shared/devices.js";
import type { Size } from "../../../shared/geometry.js";
import { MAIN_DISPLAY, type ScreenInput } from "../../../shared/screen.js";
import type { UiNode } from "../../ui-tree.js";

/**
 * What the Android driver needs from the rest of Ghosthands. It matches the shapes the hub already
 * works with: `listDevices(runAdb)`, `readUiSnapshot`, `sendInput`, `pasteTextOn`, `capture`, `sizeOf`.
 */
export interface AndroidDeps {
  listDevices(): Promise<readonly Device[]>;
  /** Same data as the hub's readUiSnapshot: nodes in device pixels and the screenshot size. */
  readUiTree(serial: string, display: string): Promise<AndroidUiSnapshot>;
  /** The video size that sendInput coordinates use, like the hub's sizeOf. */
  screenSize(serial: string, display: string): Size | undefined;
  /** Sends one input in video pixels, like the hub's sendInput. Throws when the screen is gone. */
  sendInput(serial: string, display: string, input: ScreenInput): void;
  /** Puts text on the phone's clipboard and pastes it, like the hub's pasteTextOn. */
  pasteText?(serial: string, display: string, text: string): void;
  /** One JPEG picture in screenshot pixels, like the hub's capture. */
  takePicture(serial: string, display: string, size: Size): Promise<Uint8Array>;
  sleep(ms: number): Promise<void>;
  now(): Date;
  /** Wakes the phone when it is asleep, before input goes out. Optional. */
  wake?(serial: string, display: string): Promise<void> | void;
  /** False when no Ghosthands window shows this screen, so input other than lifting a finger must not go out. Optional. */
  isShown?(serial: string, display: string): boolean;
  /** The size of the screen's latest picture, in the pixels agents tap in. Optional. */
  pictureSize?(serial: string, display: string): Size | undefined;
  /** Other displays of a device besides its main screen. Optional. */
  listDisplays?(serial: string): Promise<readonly AndroidDisplay[]> | readonly AndroidDisplay[];
}

/** The part of the hub's readUiSnapshot result the driver uses. Extra fields are fine. */
export interface AndroidUiSnapshot {
  /** Screenshot pixels, what agents see and tap. */
  readonly size: Size;
  /** Device pixels, what UiNode.bounds use. */
  readonly deviceSize: Size;
  readonly nodes: readonly UiNode[];
}

export interface AndroidDisplay {
  readonly display: string;
  readonly label?: string;
}

export interface AndroidTarget {
  readonly serial: string;
  readonly display: string;
}

/** `<serial>` for the main screen, `<serial>|<display>` for another one. */
export function formatAndroidTarget(serial: string, display: string = MAIN_DISPLAY): string {
  return display === MAIN_DISPLAY || display === "" ? serial : `${serial}|${display}`;
}

export function parseAndroidTarget(raw: string): AndroidTarget | undefined {
  const at = raw.indexOf("|");
  if (at === -1) return raw === "" ? undefined : { serial: raw, display: MAIN_DISPLAY };
  const serial = raw.slice(0, at);
  const display = raw.slice(at + 1);
  if (serial === "" || display === "") return undefined;
  return { serial, display };
}
