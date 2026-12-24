import { useEffect, useRef } from "react";
import { GRID_QUALITY_FROM, type PhoneScreen } from "./many";

/** Uses the lighter picture while many phones run side by side, and the full one again afterwards. */
export function useGridQuality(screens: readonly PhoneScreen[], enabled: boolean): void {
  const lighter = useRef<readonly PhoneScreen[]>([]);
  useEffect(() => {
    const next = enabled && screens.length >= GRID_QUALITY_FROM ? screens : [];
    const has = (list: readonly PhoneScreen[], id: string): boolean => list.some((screen) => screen.id === id);
    for (const { id, serial, display } of lighter.current) {
      if (!has(next, id)) void window.ghosthands.setScreenQuality(serial, display, "full");
    }
    for (const { id, serial, display } of next) {
      if (!has(lighter.current, id)) void window.ghosthands.setScreenQuality(serial, display, "grid");
    }
    lighter.current = next;
  }, [screens, enabled]);
}
