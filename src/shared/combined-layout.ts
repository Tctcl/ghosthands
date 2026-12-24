export const COMBINED_LAYOUTS = [
  { id: "side", label: "Side by side" },
  { id: "grid", label: "Grid" },
  { id: "corner", label: "Corner" },
] as const;
export type CombinedLayoutId = (typeof COMBINED_LAYOUTS)[number]["id"];

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface PictureSize {
  readonly width: number;
  readonly height: number;
}

const GAP = 16;

/** The largest rect of the picture's shape inside a box: centred, or against the box's bottom right. */
export function fitInside(size: PictureSize, box: Rect, align: "center" | "end" = "center"): Rect {
  if (size.width <= 0 || size.height <= 0) return box;
  const scale = Math.min(box.width / size.width, box.height / size.height);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  const share = align === "end" ? 1 : 0.5;
  return {
    x: Math.round(box.x + (box.width - width) * share),
    y: Math.round(box.y + (box.height - height) * share),
    width,
    height,
  };
}

/** Where each picture goes, in the order they are drawn. */
export function combinedRects(layout: CombinedLayoutId, sizes: readonly PictureSize[], out: PictureSize): Rect[] {
  const count = sizes.length;
  if (count === 0) return [];
  if (layout === "corner") {
    // The first fills the picture. The others stack up from the bottom right corner.
    const height = (out.height - GAP * count) / Math.max(2.5, count - 1);
    return sizes.map((size, index) =>
      index === 0
        ? fitInside(size, { x: 0, y: 0, ...out })
        : fitInside(
            size,
            { x: out.width * 0.6 - GAP, y: out.height - index * (height + GAP), width: out.width * 0.4, height },
            "end",
          ),
    );
  }
  const columns = layout === "side" ? count : Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const width = (out.width - GAP * (columns + 1)) / columns;
  const height = (out.height - GAP * (rows + 1)) / rows;
  return sizes.map((size, index) =>
    fitInside(size, {
      x: GAP + (index % columns) * (width + GAP),
      y: GAP + Math.floor(index / columns) * (height + GAP),
      width,
      height,
    }),
  );
}
