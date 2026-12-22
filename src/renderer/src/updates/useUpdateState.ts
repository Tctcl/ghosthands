import { useEffect, useState } from "react";
import type { UpdateState } from "../../../shared/updates.js";

/** Subscribes to update state pushed by the main process. */
export function useUpdateState(): {
  readonly state: UpdateState | undefined;
  readonly setState: (next: UpdateState) => void;
} {
  const [state, setState] = useState<UpdateState>();
  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.ghosthands.onUpdateState((next) => {
      if (!cancelled) setState(next);
    });
    void window.ghosthands.updateState().then(
      (next) => {
        if (!cancelled) setState(next);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return { state, setState };
}
