import { useEffect, useState, type RefObject } from "react";
import type { AdapterWatch, RunningRules } from "../../shared/adapters/state.js";

interface CanvasPlace {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function endTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * Shows what Ghosthands reads by itself on this screen, and rules that act by themselves.
 * Both work without an agent call, so the user has to see them here.
 */
export function WatchOverlay({
  serial,
  display,
  canvasRef,
}: {
  serial: string;
  display: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}) {
  const [watch, setWatch] = useState<AdapterWatch>();
  const [rules, setRules] = useState<RunningRules>();
  const [place, setPlace] = useState<CanvasPlace>();

  useEffect(() => {
    let active = true;
    const pick = (list: readonly RunningRules[] | undefined): void => {
      if (active) setRules(list?.find((item) => item.serial === serial && item.display === display));
    };
    void window.ghosthands.agentsState().then(
      (state) => pick(state.runningRules),
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "state") pick(event.state.runningRules);
      if (event.kind !== "watch" || event.watch.serial !== serial || event.watch.display !== display) return;
      setWatch(event.watch.boxes.length === 0 ? undefined : event.watch);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [serial, display]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const measure = (): void =>
      setPlace({ left: canvas.offsetLeft, top: canvas.offsetTop, width: canvas.offsetWidth, height: canvas.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    measure();
    return () => observer.disconnect();
  }, [canvasRef]);

  if (place === undefined || (watch === undefined && rules === undefined)) return null;
  return (
    <div className="watch-overlay" style={place}>
      {watch?.boxes.map(({ name, area: [x, y, width, height] }) => (
        <span
          key={name}
          className="watch-box"
          title={name}
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }}
        />
      ))}
      <div className="watch-badges">
        {watch !== undefined && (
          <span className="chip small" title={`Ghosthands reads: ${watch.boxes.map((box) => box.name).join(", ")}`}>
            Reading {watch.boxes.length}
          </span>
        )}
        {rules !== undefined && (
          <span className="chip small watch-rules" title={`Rules of ${rules.agentName} act by themselves until ${endTime(rules.until)}`}>
            <span className="watch-dot" style={{ background: `var(--agent-${rules.slot})` }} aria-hidden="true" />
            Rules
            <button type="button" className="btn small" aria-label={`Stop the rules of ${rules.agentName}`} onClick={() => window.ghosthands.stopRules(serial, display)}>
              Stop
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
