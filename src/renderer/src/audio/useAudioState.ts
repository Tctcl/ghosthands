import { useEffect, useState } from "react";
import type { AudioStateEvent } from "../../../shared/audio.js";

export interface AudioRuntimeView {
  readonly state: AudioStateEvent | undefined;
  readonly loaded: boolean;
}

/** Phone mic and phone speaker state from main, updated by audio state events. */
export function usePhoneAudioState(): AudioRuntimeView {
  const [state, setState] = useState<AudioStateEvent>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void window.ghosthands
      .audioState()
      .then((next) => {
        if (cancelled) return;
        setState(next);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    const unsubscribe = window.ghosthands.onAudioState((event) => {
      if (cancelled) return;
      setState(event);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return { state, loaded };
}
