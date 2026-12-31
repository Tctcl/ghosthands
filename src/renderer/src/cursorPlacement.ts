/** Where an agent cursor and its label fit inside the panel, in page pixels. */
export interface CursorPoint {
  readonly left: number;
  readonly top: number;
}

export interface CursorBounds {
  readonly width: number;
  readonly height: number;
}

export interface CursorLabelSize {
  readonly width: number;
  readonly height: number;
}

export type CursorLabelSide = "left" | "right";

export interface CursorPlacement {
  /** The translate offset for the cursor element. */
  readonly left: number;
  readonly top: number;
  readonly labelSide: CursorLabelSide;
  readonly labelMaxWidth: number;
}

const MARK_LEFT = -7;
const MARK_TOP = -2;
const MARK_WIDTH = 24;
const MARK_HEIGHT = 32.5;
const LABEL_GAP = 4;
const LABEL_TOP = 10;
const MARK_RIGHT_LIMIT = MARK_LEFT + MARK_WIDTH;
const MARK_BOTTOM_LIMIT = MARK_TOP + MARK_HEIGHT;
const LABEL_RIGHT_OFFSET = MARK_RIGHT_LIMIT + LABEL_GAP;
const LABEL_LEFT_OFFSET = -MARK_LEFT + LABEL_GAP;
const LABEL_CLEARANCE = 28;

/** How long a cursor keeps its name label after it appears or acts, before only the cursor stays. */
export const CURSOR_LABEL_MS = 1500;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Keeps the whole cursor mark and its name label inside the panel. The label stays on the right unless
 * that would leave the panel; near the right edge it flips to the left. On a narrow panel it is capped.
 */
export function placeCursor(point: CursorPoint, bounds: CursorBounds, label: CursorLabelSize): CursorPlacement {
  const width = Math.max(0, bounds.width);
  const height = Math.max(0, bounds.height);
  const labelMaxWidth = Math.max(0, width - LABEL_CLEARANCE);
  const labelWidth = Math.min(Math.max(0, label.width), labelMaxWidth);
  const bottomExtent = Math.max(MARK_BOTTOM_LIMIT, LABEL_TOP + Math.max(0, label.height));
  const left = clamp(point.left, -MARK_LEFT, width - MARK_RIGHT_LIMIT);
  const top = clamp(point.top, -MARK_TOP, height - bottomExtent);

  const rightMax = width - (LABEL_RIGHT_OFFSET + labelWidth);
  const leftMin = LABEL_LEFT_OFFSET + labelWidth;
  const rightFits = rightMax >= -MARK_LEFT;
  const leftFits = leftMin <= width - MARK_RIGHT_LIMIT;

  if (rightFits && left >= -MARK_LEFT && left <= rightMax) {
    return { left, top, labelSide: "right", labelMaxWidth };
  }
  if (leftFits && left >= leftMin && left <= width - MARK_RIGHT_LIMIT) {
    return { left, top, labelSide: "left", labelMaxWidth };
  }
  if (rightFits && leftFits) {
    const toRight = clamp(left, -MARK_LEFT, rightMax);
    const toLeft = clamp(left, leftMin, width - MARK_RIGHT_LIMIT);
    if (Math.abs(toRight - left) <= Math.abs(toLeft - left)) {
      return { left: toRight, top, labelSide: "right", labelMaxWidth };
    }
    return { left: toLeft, top, labelSide: "left", labelMaxWidth };
  }
  if (leftFits) {
    return { left: clamp(left, leftMin, width - MARK_RIGHT_LIMIT), top, labelSide: "left", labelMaxWidth };
  }
  if (rightFits) {
    return { left: clamp(left, -MARK_LEFT, rightMax), top, labelSide: "right", labelMaxWidth };
  }
  return { left, top, labelSide: "right", labelMaxWidth };
}
