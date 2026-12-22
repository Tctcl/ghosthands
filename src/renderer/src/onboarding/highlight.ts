/** Viewport rectangle in CSS pixels, relative to the window. */
export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type TourPlacement = "top" | "bottom" | "left" | "right" | "center";

export interface TourLayout {
  readonly placement: TourPlacement;
  readonly highlight: Rect | undefined;
  readonly tooltip: Rect;
}

export interface TourLayoutOptions {
  /** Extra space around the highlighted element. */
  readonly padding?: number;
  /** Space between the highlight and the tooltip. */
  readonly gap?: number;
  /** Minimum space between the tooltip and the window edge. */
  readonly margin?: number;
}

export const DEFAULT_TOUR_LAYOUT: Required<TourLayoutOptions> = {
  padding: 6,
  gap: 12,
  margin: 12,
};

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function intersectsViewport(rect: Rect, viewport: Size): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.left < viewport.width &&
    rect.top < viewport.height &&
    rect.left + rect.width > 0 &&
    rect.top + rect.height > 0
  );
}

/** Expands a target rect by padding and keeps it inside the viewport. */
export function expandTargetRect(target: Rect, padding: number, viewport: Size): Rect {
  const left = clamp(target.left - padding, 0, Math.max(0, viewport.width));
  const top = clamp(target.top - padding, 0, Math.max(0, viewport.height));
  const right = clamp(target.left + target.width + padding, 0, Math.max(0, viewport.width));
  const bottom = clamp(target.top + target.height + padding, 0, Math.max(0, viewport.height));
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function centerTooltip(tooltip: Size, viewport: Size, margin: number): Rect {
  const width = Math.max(0, tooltip.width);
  const height = Math.max(0, tooltip.height);
  const left = clamp((viewport.width - width) / 2, margin, Math.max(margin, viewport.width - margin - width));
  const top = clamp((viewport.height - height) / 2, margin, Math.max(margin, viewport.height - margin - height));
  return { left, top, width, height };
}

function choosePlacement(
  highlight: Rect,
  tooltip: Size,
  viewport: Size,
  gap: number,
  margin: number,
): Exclude<TourPlacement, "center"> {
  const space = {
    bottom: viewport.height - margin - (highlight.top + highlight.height) - gap,
    top: highlight.top - margin - gap,
    right: viewport.width - margin - (highlight.left + highlight.width) - gap,
    left: highlight.left - margin - gap,
  };
  if (space.bottom >= tooltip.height) return "bottom";
  if (space.top >= tooltip.height) return "top";
  if (space.right >= tooltip.width) return "right";
  if (space.left >= tooltip.width) return "left";

  const candidates: readonly { readonly placement: Exclude<TourPlacement, "center">; readonly ratio: number }[] = [
    { placement: "bottom", ratio: space.bottom / Math.max(1, tooltip.height) },
    { placement: "top", ratio: space.top / Math.max(1, tooltip.height) },
    { placement: "right", ratio: space.right / Math.max(1, tooltip.width) },
    { placement: "left", ratio: space.left / Math.max(1, tooltip.width) },
  ];
  let best = candidates[0];
  for (const candidate of candidates) {
    if (best === undefined || candidate.ratio > best.ratio) best = candidate;
  }
  return best?.placement ?? "bottom";
}

function positionTooltip(
  highlight: Rect,
  tooltip: Size,
  placement: Exclude<TourPlacement, "center">,
  viewport: Size,
  gap: number,
  margin: number,
): Rect {
  const width = Math.max(0, tooltip.width);
  const height = Math.max(0, tooltip.height);
  const centeredLeft = highlight.left + highlight.width / 2 - width / 2;
  const centeredTop = highlight.top + highlight.height / 2 - height / 2;

  let rawLeft: number;
  let rawTop: number;
  switch (placement) {
    case "top":
      rawLeft = centeredLeft;
      rawTop = highlight.top - gap - height;
      break;
    case "bottom":
      rawLeft = centeredLeft;
      rawTop = highlight.top + highlight.height + gap;
      break;
    case "left":
      rawLeft = highlight.left - gap - width;
      rawTop = centeredTop;
      break;
    case "right":
      rawLeft = highlight.left + highlight.width + gap;
      rawTop = centeredTop;
      break;
  }

  const maxLeft = Math.max(margin, viewport.width - margin - width);
  const maxTop = Math.max(margin, viewport.height - margin - height);
  return {
    left: clamp(rawLeft, margin, maxLeft),
    top: clamp(rawTop, margin, maxTop),
    width,
    height,
  };
}

/**
 * Positions the tour highlight and tooltip for one step.
 * A missing or off-screen target centers the tooltip and leaves no highlight.
 */
export function computeTourLayout(
  target: Rect | undefined,
  tooltip: Size,
  viewport: Size,
  options: TourLayoutOptions = {},
): TourLayout {
  const padding = Math.max(0, options.padding ?? DEFAULT_TOUR_LAYOUT.padding);
  const gap = Math.max(0, options.gap ?? DEFAULT_TOUR_LAYOUT.gap);
  const margin = Math.max(0, options.margin ?? DEFAULT_TOUR_LAYOUT.margin);
  const tooltipSize: Size = { width: Math.max(0, tooltip.width), height: Math.max(0, tooltip.height) };

  if (
    target === undefined ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    !intersectsViewport(target, viewport)
  ) {
    return {
      placement: "center",
      highlight: undefined,
      tooltip: centerTooltip(tooltipSize, viewport, margin),
    };
  }

  const highlight = expandTargetRect(target, padding, viewport);
  if (highlight.width <= 0 || highlight.height <= 0) {
    return {
      placement: "center",
      highlight: undefined,
      tooltip: centerTooltip(tooltipSize, viewport, margin),
    };
  }

  const placement = choosePlacement(highlight, tooltipSize, viewport, gap, margin);
  return {
    placement,
    highlight,
    tooltip: positionTooltip(highlight, tooltipSize, placement, viewport, gap, margin),
  };
}
