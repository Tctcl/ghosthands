import { fileTypeLabel } from "../../../shared/files.js";

export type SortKey = "name" | "type" | "size";
export type SortDir = "asc" | "desc";
export interface FileSort {
  readonly key: SortKey;
  readonly dir: SortDir;
}

/** The sort after clicking a column header: toggle direction on the same key, else sort that key ascending. */
export function nextSort(current: FileSort, key: SortKey): FileSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: "asc" };
}

interface SortableEntry {
  readonly name: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
}

/**
 * Sorts entries by the chosen column and direction. Folders always come before files, so a sort
 * never scatters them; within each group the key and direction decide the order, with the name as
 * the tie-breaker.
 */
export function sortEntries<T extends SortableEntry>(entries: readonly T[], sort: FileSort): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...entries].toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    let cmp: number;
    switch (sort.key) {
      case "name":
        cmp = a.name.localeCompare(b.name);
        break;
      case "type":
        cmp = fileTypeLabel(a).localeCompare(fileTypeLabel(b)) || a.name.localeCompare(b.name);
        break;
      case "size":
        cmp = (a.size ?? 0) - (b.size ?? 0) || a.name.localeCompare(b.name);
        break;
    }
    return cmp * sign;
  });
}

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
