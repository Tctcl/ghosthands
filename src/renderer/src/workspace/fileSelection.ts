/**
 * The selection after a click, following the usual file-manager rules: a plain click selects just
 * the row, Ctrl (or Cmd) toggles it, and Shift selects the range from the anchor. `order` is the
 * list of paths in display order, used for Shift ranges.
 */
export function nextSelection(
  order: readonly string[],
  current: ReadonlySet<string>,
  anchor: string | undefined,
  clicked: string,
  mods: { readonly ctrl: boolean; readonly shift: boolean },
): { readonly paths: ReadonlySet<string>; readonly anchor: string } {
  if (mods.shift && anchor !== undefined) {
    const from = order.indexOf(anchor);
    const to = order.indexOf(clicked);
    if (from >= 0 && to >= 0) {
      const [lo, hi] = from < to ? [from, to] : [to, from];
      return { paths: new Set(order.slice(lo, hi + 1)), anchor };
    }
  }
  if (mods.ctrl) {
    const paths = new Set(current);
    if (paths.has(clicked)) paths.delete(clicked);
    else paths.add(clicked);
    return { paths, anchor: clicked };
  }
  return { paths: new Set([clicked]), anchor: clicked };
}
