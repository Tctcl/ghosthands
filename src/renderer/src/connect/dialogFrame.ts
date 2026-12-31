/** The fixed place and size of the Connect dialog, below the top bar on every tab. */
export interface ConnectDialogFrame {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
}

export const TOPBAR_HEIGHT = 56;
const DIALOG_MAX_WIDTH = 960;
const DIALOG_MAX_HEIGHT = 700;
const EDGE_GAP = 16;
const TOP_GAP = 12;

/** One size and place for every tab, with room for the top bar even in a small window. */
export function connectDialogFrame(viewportWidth: number, viewportHeight: number): ConnectDialogFrame {
  const safeWidth = Math.max(0, viewportWidth);
  const safeHeight = Math.max(0, viewportHeight);
  const width = Math.max(0, Math.min(DIALOG_MAX_WIDTH, safeWidth - EDGE_GAP * 2));
  const safeTop = Math.min(safeHeight, TOPBAR_HEIGHT + TOP_GAP);
  const availableHeight = Math.max(0, safeHeight - safeTop - EDGE_GAP);
  const height = Math.min(DIALOG_MAX_HEIGHT, availableHeight);
  const left = Math.max(0, Math.round((safeWidth - width) / 2));
  const top = safeTop + Math.max(0, Math.round((availableHeight - height) / 2));
  return { width, height, left, top };
}
