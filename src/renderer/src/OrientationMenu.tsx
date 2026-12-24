import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ORIENTATION_LABELS,
  PRIMARY_ORIENTATIONS,
  REVERSE_ORIENTATIONS,
  orientationLabel,
  type DeviceOrientation,
} from "../../shared/orientation.js";
import type { QuarterTurn } from "../../shared/screen.js";
import { useFloating } from "./floating";
import { Icon } from "./Icons";

const PICTURE_TURNS: readonly { readonly turn: QuarterTurn; readonly label: string }[] = [
  { turn: 0, label: "Not turned" },
  { turn: 90, label: "Turned right" },
  { turn: 270, label: "Turned left" },
  { turn: 180, label: "Upside down" },
];

/**
 * The rotate menu of a screen. "Picture only" turns the video in Ghosthands and nothing on the
 * phone. "Phone itself" changes Android's rotation through adb.
 */
export function OrientationMenu({
  turn,
  onTurn,
  phone,
}: {
  turn: QuarterTurn;
  onTurn: (turn: QuarterTurn) => void;
  /** Missing for screens that have no rotation of their own. */
  phone?: { readonly orientation: DeviceOrientation; readonly pending: boolean; readonly onSelect: (orientation: DeviceOrientation) => void };
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useFloating(open, button, menu, "top");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (wrap.current?.contains(event.target as Node) !== true) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => {
      const items = menu.current?.querySelectorAll<HTMLButtonElement>("button[role='menuitemradio']");
      const selected = items === undefined ? undefined : [...items].find((item) => item.getAttribute("aria-checked") === "true");
      (selected ?? items?.[0])?.focus();
    });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (action: () => void): void => {
    setOpen(false);
    button.current?.focus();
    action();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = menu.current?.querySelectorAll<HTMLButtonElement>("button[role='menuitemradio']");
    if (items === undefined || items.length === 0) return;
    const list = [...items];
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        list[(index + 1 + list.length) % list.length]?.focus();
        break;
      case "ArrowUp":
        event.preventDefault();
        list[(index - 1 + list.length) % list.length]?.focus();
        break;
      case "Home":
        event.preventDefault();
        list[0]?.focus();
        break;
      case "End":
        event.preventDefault();
        list[list.length - 1]?.focus();
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  };

  const item = (key: string, label: string, checked: boolean, action: () => void, disabled = false) => (
    <button
      key={key}
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      disabled={disabled}
      className="orientation-item"
      onClick={() => choose(action)}
    >
      <span className="orientation-check" aria-hidden="true">
        {checked ? <Icon name="check" size="xs" /> : null}
      </span>
      <span>{label}</span>
    </button>
  );
  const phoneLabel = phone === undefined ? "" : ` Phone: ${orientationLabel(phone.orientation)}.`;

  return (
    <div className="orientation-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="btn orientation-btn"
        aria-label={`Rotate. Picture: ${PICTURE_TURNS.find((entry) => entry.turn === turn)?.label ?? ""}.${phoneLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title="Rotate the picture or the phone"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="rotate" size="sm" />
      </button>
      {open && (
        <div
          ref={menu}
          popover="manual"
          id={menuId}
          className="menu orientation-menu"
          role="menu"
          aria-label="Rotate"
          onKeyDown={onMenuKeyDown}
        >
          <div role="group" aria-label="Picture only">
            <span className="orientation-group-label">Picture only</span>
            {PICTURE_TURNS.map((entry) => item(`picture-${entry.turn}`, entry.label, entry.turn === turn, () => onTurn(entry.turn)))}
            <p className="menu-hint">Turns the video here. The phone stays as it is.</p>
          </div>
          {phone !== undefined && (
            <div role="group" aria-label="Phone itself">
              <div className="menu-sep" role="separator" />
              <span className="orientation-group-label">Phone itself</span>
              {[...PRIMARY_ORIENTATIONS, ...REVERSE_ORIENTATIONS].map((value) =>
                item(value, ORIENTATION_LABELS[value], phone.orientation === value, () => phone.onSelect(value), phone.pending),
              )}
              <p className="menu-hint">Changes Android's rotation. Auto follows the phone's sensors.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
