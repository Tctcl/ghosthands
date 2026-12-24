import type { AdapterElement } from "../../shared/adapters/schema.js";
import type { Size } from "../../shared/geometry.js";
import type { UiNode } from "../ui-tree.js";

export interface ScreenElements {
  readonly nodes: readonly UiNode[];
  readonly size: Size;
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase().replaceAll(/\s+/g, " ") === b.trim().toLowerCase().replaceAll(/\s+/g, " ");

/** The first visible element that fits every given part. An id may leave out the app's name. */
export function findElement(nodes: readonly UiNode[], wanted: AdapterElement): UiNode | undefined {
  return nodes.find(
    (node) =>
      node.visibleToUser &&
      node.bounds.right > node.bounds.left &&
      node.bounds.bottom > node.bounds.top &&
      (wanted.text === undefined || same(node.text, wanted.text)) &&
      (wanted.description === undefined || same(node.description, wanted.description)) &&
      (wanted.id === undefined || node.resourceId === wanted.id || node.resourceId.endsWith(`/${wanted.id}`)),
  );
}

/** The middle of an element as fractions of the screen. */
export function elementPlace(node: UiNode, size: Size): readonly [number, number] {
  const clamp = (value: number): number => Math.min(1, Math.max(0, value));
  return [
    clamp((node.bounds.left + node.bounds.right) / 2 / Math.max(1, size.width)),
    clamp((node.bounds.top + node.bounds.bottom) / 2 / Math.max(1, size.height)),
  ];
}
