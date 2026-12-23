export interface RestorableWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
}

/** Shows, restores and focuses the main window after a second launch. False when there is none. */
export function bringMainWindowForward(window: RestorableWindow | undefined): boolean {
  if (window === undefined || window.isDestroyed()) return false;
  if (window.isMinimized()) window.restore();
  if (!window.isVisible()) window.show();
  window.focus();
  return true;
}
