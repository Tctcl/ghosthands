import { useLayoutEffect, type RefObject } from "react";

export type FloatingSide = "top" | "bottom" | "right";

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

const GAP = 8;
const MARGIN = 8;

/**
 * Where a menu goes next to its button: on the preferred side, flipped when only the other side has
 * room, and always kept inside the window.
 */
export function floatingPosition(
  anchor: Box,
  menu: Size,
  viewport: Size,
  side: FloatingSide,
): { readonly left: number; readonly top: number } {
  const clampLeft = (value: number): number =>
    Math.max(MARGIN, Math.min(value, viewport.width - menu.width - MARGIN));
  const clampTop = (value: number): number =>
    Math.max(MARGIN, Math.min(value, viewport.height - menu.height - MARGIN));
  if (side === "right") return { left: clampLeft(anchor.right + GAP), top: clampTop(anchor.top) };
  const above = anchor.top - GAP - menu.height;
  const below = anchor.bottom + GAP;
  const fitsAbove = above >= MARGIN;
  const fitsBelow = below + menu.height <= viewport.height - MARGIN;
  const top = side === "top" ? (fitsAbove || !fitsBelow ? above : below) : fitsBelow || !fitsAbove ? below : above;
  return { left: clampLeft(anchor.right - menu.width), top: clampTop(top) };
}

/**
 * Shows an open menu in the browser's top layer, next to its button, so no panel can clip or cover
 * it. The menu element needs `popover="manual"`; it stays a DOM child of whatever renders it.
 */
export function useFloating(
  /** False when closed. Pass a key instead of true when the menu can jump to another button. */
  open: boolean | string,
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  side: FloatingSide,
): void {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (open === false || anchor === null || menu === null) return;
    menu.showPopover();
    const place = (): void => {
      const { left, top } = floatingPosition(
        anchor.getBoundingClientRect(),
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
        side,
      );
      Object.assign(menu.style, { position: "fixed", inset: "auto", margin: "0", left: `${left}px`, top: `${top}px` });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [open, anchorRef, menuRef, side]);
}
