import { MAIN_DISPLAY, screenKey } from "../shared/screen.js";

interface Shown {
  readonly serial: string;
  readonly display: string;
  readonly windows: Set<number>;
}

/**
 * Which screens a window is really drawing. A stream can outlive its picture, for example when the
 * window reloads, and an agent must never act on a screen nobody can see.
 */
export class ShownScreens {
  private readonly shown = new Map<string, Shown>();

  show(window: number, serial: string, display: string = MAIN_DISPLAY): void {
    const key = screenKey(serial, display);
    const entry = this.shown.get(key) ?? { serial, display, windows: new Set<number>() };
    entry.windows.add(window);
    this.shown.set(key, entry);
  }

  hide(window: number, serial: string, display: string = MAIN_DISPLAY): void {
    const key = screenKey(serial, display);
    const entry = this.shown.get(key);
    entry?.windows.delete(window);
    if (entry?.windows.size === 0) this.shown.delete(key);
  }

  isShown(serial: string, display: string = MAIN_DISPLAY): boolean {
    return this.shown.has(screenKey(serial, display));
  }

  /** A window reloaded, crashed or closed. Returns the screens that no window shows any more. */
  forget(window: number): { readonly serial: string; readonly display: string }[] {
    const gone: { readonly serial: string; readonly display: string }[] = [];
    for (const [key, { serial, display, windows }] of this.shown) {
      if (!windows.delete(window) || windows.size > 0) continue;
      this.shown.delete(key);
      gone.push({ serial, display });
    }
    return gone;
  }
}
