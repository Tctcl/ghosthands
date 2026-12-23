import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ORIENTATION_LABELS,
  PRIMARY_ORIENTATIONS,
  REVERSE_ORIENTATIONS,
  orientationLabel,
  type DeviceOrientation,
} from "../../shared/orientation.js";
import { useFloating } from "./floating";
import { Icon } from "./Icons";

/**
 * The rotate control for a phone: Auto, Portrait and Landscape at the top, with the two
 * reverse variants in a small second group. Selecting one sends adb rotation settings.
 */
export function OrientationMenu({
  orientation,
  disabled = false,
  pending = false,
  label = "Phone orientation",
  compact = false,
  onSelect,
}: {
  orientation: DeviceOrientation;
  disabled?: boolean;
  pending?: boolean;
  label?: string;
  compact?: boolean;
  onSelect: (orientation: DeviceOrientation) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useFloating(open, button, menu, "top");
  const current = orientationLabel(orientation);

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

  const choose = (next: DeviceOrientation): void => {
    setOpen(false);
    button.current?.focus();
    onSelect(next);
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

  const item = (value: DeviceOrientation) => (
    <button
      key={value}
      type="button"
      role="menuitemradio"
      aria-checked={orientation === value}
      className="orientation-item"
      onClick={() => choose(value)}
    >
      <span className="orientation-check" aria-hidden="true">
        {orientation === value ? <Icon name="check" size="xs" /> : null}
      </span>
      <span>{ORIENTATION_LABELS[value]}</span>
    </button>
  );

  return (
    <div className={compact ? "orientation-wrap compact" : "orientation-wrap"} ref={wrap}>
      <button
        ref={button}
        type="button"
        className="btn orientation-btn"
        disabled={disabled || pending}
        aria-label={`${label}: ${current}. Change orientation`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={disabled ? "Open a phone to change its orientation" : `${label}: ${current}`}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="rotate" size="sm" />
        <span>{compact ? current : `${label}: ${current}`}</span>
      </button>
      {open && (
        <div
          ref={menu}
          popover="manual"
          id={menuId}
          className="menu orientation-menu"
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
        >
          {PRIMARY_ORIENTATIONS.map(item)}
          <div className="menu-sep" role="separator" />
          <span className="orientation-group-label">Reverse</span>
          {REVERSE_ORIENTATIONS.map(item)}
          <p className="menu-hint">Auto follows the phone's sensors. The lock screen always stays upright.</p>
        </div>
      )}
    </div>
  );
}
