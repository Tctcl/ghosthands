import { useSyncExternalStore } from "react";
import { takePicture } from "./player";

let sources: readonly string[] = [];
const listeners = new Set<() => void>();

// Subscribed when the window's code loads, so the first event is never missed.
if (typeof window !== "undefined") {
  window.ghosthands.onMediaEvent((event) => {
    if (event.kind === "picture") {
      const { requestId } = event;
      takePicture(event.source).then(
        (picture) => window.ghosthands.sendPicture({ requestId, ok: true, ...picture }),
        (error: unknown) =>
          window.ghosthands.sendPicture({ requestId, ok: false, error: error instanceof Error ? error.message : String(error) }),
      );
      return;
    }
    if (event.kind !== "obs") return;
    sources = event.sources;
    for (const listener of listeners) listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while OBS shows this running screen or camera. */
export function useInObs(source: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => source !== undefined && sources.includes(source));
}

/** Copies a source's address for OBS. Returns what went wrong, if anything. */
export async function copyObsAddress(source: string): Promise<string | undefined> {
  try {
    const result = await window.ghosthands.obsAddress(source);
    if (!result.ok) return result.error;
    await window.ghosthands.copyText(result.url);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
