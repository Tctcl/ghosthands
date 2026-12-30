import { useEffect, type RefObject } from "react";
import { createHistogramPoller, drawHistogram } from "./histogram";

const SAMPLE_SIZE = 64;

/** Redraws the histogram from the shown picture at most ten times a second while it is visible. */
export function useHistogram(
  sourceRef: RefObject<HTMLCanvasElement | null>,
  targetRef: RefObject<HTMLCanvasElement | null>,
  visible: boolean,
): void {
  useEffect(() => {
    if (!visible) return;
    const sampler = document.createElement("canvas");
    sampler.width = SAMPLE_SIZE;
    sampler.height = SAMPLE_SIZE;
    const context = sampler.getContext("2d", { willReadFrequently: true });
    if (context === null) return;
    const poller = createHistogramPoller(
      () => {
        if (document.visibilityState === "hidden") return undefined;
        const source = sourceRef.current;
        if (source === null || targetRef.current === null || source.width === 0 || source.height === 0) {
          return undefined;
        }
        try {
          context.drawImage(source, 0, 0, sampler.width, sampler.height);
          return context.getImageData(0, 0, sampler.width, sampler.height).data;
        } catch {
          return undefined;
        }
      },
      (bins) => {
        const target = targetRef.current;
        if (target === null) return;
        const color = getComputedStyle(target).color;
        drawHistogram(target, bins, color === "" ? "currentColor" : color);
      },
    );
    return () => poller.stop();
  }, [visible, sourceRef, targetRef]);
}
