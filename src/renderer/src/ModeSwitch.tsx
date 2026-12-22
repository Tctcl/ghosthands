import type { KeyboardEvent } from "react";
import { modeLabel } from "./modes";
import { visibleModes as orderedVisibleModes } from "./disclosure";
import type { Mode } from "./modes";

export const tabId = (mode: Mode) => `mode-tab-${mode}`;
export const panelId = (mode: Mode) => `mode-panel-${mode}`;

/** The visible mode tabs, as an accessible tab list with arrow-key navigation and Ctrl+1..6 shortcuts. */
export function ModeSwitch({
  mode,
  visible,
  onChange,
}: {
  mode: Mode;
  visible: readonly Mode[];
  onChange: (mode: Mode) => void;
}) {
  const modes = orderedVisibleModes(visible);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (modes.length === 0) return;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (index + 1) % modes.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (index - 1 + modes.length) % modes.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = modes.length - 1;
        break;
      default:
        return;
    }
    const next = modes[nextIndex];
    if (next === undefined) return;
    event.preventDefault();
    onChange(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <div className="mode-tabs" role="tablist" aria-label="Mode" data-tour="mode-switcher">
      {modes.map((item, index) => {
        const selected = item === mode;
        return (
          <button
            key={item}
            id={tabId(item)}
            type="button"
            role="tab"
            className="mode-tab"
            aria-selected={selected}
            aria-controls={panelId(item)}
            tabIndex={selected ? 0 : -1}
            title={`${modeLabel(item)} (Ctrl+${index + 1})`}
            onClick={() => onChange(item)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {modeLabel(item)}
          </button>
        );
      })}
    </div>
  );
}
