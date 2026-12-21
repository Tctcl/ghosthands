import { useEffect, useState } from "react";

export interface ScreenPerformance {
  readonly fps?: number;
  readonly bitrateKbps?: number;
  readonly latencyMs?: number;
}

interface Counter {
  frames: number;
  bytes: number;
}

/** Counts decoded frames by device from screen events for the sidebar's live performance lines. */
export function useScreenStats(): Readonly<Record<string, ScreenPerformance>> {
  const [stats, setStats] = useState<Readonly<Record<string, ScreenPerformance>>>({});

  useEffect(() => {
    const counters = new Map<string, Counter>();
    const unsubscribe = window.ghosthands.onScreenEvent((event) => {
      if (event.kind === "frame") {
        const current = counters.get(event.serial) ?? { frames: 0, bytes: 0 };
        current.frames += 1;
        current.bytes += event.data.length;
        counters.set(event.serial, current);
      } else if (event.kind === "status" && (event.status === "stopped" || event.status === "error")) {
        counters.delete(event.serial);
      }
    });
    const timer = setInterval(() => {
      const next: Record<string, ScreenPerformance> = {};
      for (const [serial, counter] of counters) {
        if (counter.frames === 0) continue;
        next[serial] = {
          fps: counter.frames,
          bitrateKbps: Math.round((counter.bytes * 8) / 1000),
        };
      }
      counters.clear();
      setStats(next);
    }, 1_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  return stats;
}

export function formatBitrate(kbps: number | undefined): string {
  if (kbps === undefined || kbps <= 0) return "—";
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(1)} Mb/s`;
  return `${kbps} kb/s`;
}

export function performanceLine(stats: ScreenPerformance | undefined): string {
  const fps = stats?.fps === undefined ? "— fps" : `${stats.fps} fps`;
  const bitrate = formatBitrate(stats?.bitrateKbps);
  const latency = stats?.latencyMs === undefined ? "— ms" : `${stats.latencyMs} ms`;
  return `${fps} · ${bitrate} · ${latency}`;
}
