import { useCallback, useEffect, useState } from "react";
import { formatScreenId, isQuarterTurn, screenId, type QuarterTurn } from "../../shared/screen.js";

const KEY = "ghosthands.picture-turn.";
const CHANGED = "ghosthands:picture-turn";

function read(key: string): QuarterTurn {
  const value = Number(window.localStorage.getItem(key) ?? 0);
  return isQuarterTurn(value) ? value : 0;
}

/** How far the picture of a screen is turned in Ghosthands. The phone itself stays as it is. */
export function usePictureTurn(serial: string, display: string): readonly [QuarterTurn, (turn: QuarterTurn) => void] {
  const key = KEY + formatScreenId(screenId(serial, display));
  const [state, setState] = useState(() => ({ key, turn: read(key) }));
  const turn = state.key === key ? state.turn : read(key);

  useEffect(() => {
    const update = (): void => setState({ key, turn: read(key) });
    update();
    // "storage" covers the pop-out window, the own event covers this one.
    window.addEventListener("storage", update);
    window.addEventListener(CHANGED, update);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener(CHANGED, update);
    };
  }, [key]);

  const setTurn = useCallback(
    (next: QuarterTurn): void => {
      if (next === 0) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, String(next));
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );
  return [turn, setTurn];
}
