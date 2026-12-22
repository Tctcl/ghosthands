import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { computeTourLayout, type Rect, type Size } from "./highlight";
import type { TourStep } from "./tourSteps";

export interface TourOutcome {
  readonly completed: boolean;
  readonly visited: readonly string[];
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * A coach-mark tour over the real interface. The highlight and tooltip are
 * positioned by the pure layout functions in highlight.ts.
 */
export function TourOverlay({
  steps,
  label,
  onDone,
}: {
  readonly steps: readonly TourStep[];
  readonly label: string;
  readonly onDone: (outcome: TourOutcome) => void;
}) {
  const [index, setIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<Rect>();
  const [viewport, setViewport] = useState<Size>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const [tooltipSize, setTooltipSize] = useState<Size>({ width: 360, height: 170 });
  const tooltipRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const visited = useRef<readonly string[]>([]);

  const step = steps[index];
  const target = step?.target;
  const stepId = step?.id;

  useEffect(() => {
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : null;
    return () => {
      previousFocus.current?.focus();
    };
  }, []);

  useEffect(() => {
    if (target === undefined) return;
    const measure = (): void => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const element = document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
      if (element === null) {
        setTargetRect(undefined);
        return;
      }
      const rect = element.getBoundingClientRect();
      setTargetRect({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [target]);

  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (tooltip === null) return;
    const measure = (): void => {
      const rect = tooltip.getBoundingClientRect();
      setTooltipSize({ width: rect.width, height: rect.height });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(tooltip);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (stepId === undefined) return;
    tooltipRef.current?.focus();
  }, [stepId]);

  if (step === undefined) return null;

  const layout = computeTourLayout(targetRect, tooltipSize, viewport, { padding: 6, gap: 12, margin: 12 });
  const last = index >= steps.length - 1;

  const remember = (): void => {
    if (!visited.current.includes(step.id)) visited.current = [...visited.current, step.id];
  };

  const goNext = (): void => {
    if (last) {
      remember();
      onDone({ completed: true, visited: visited.current });
      return;
    }
    remember();
    setIndex((current) => Math.min(current + 1, steps.length - 1));
  };

  const goBack = (): void => {
    setIndex((current) => Math.max(current - 1, 0));
  };

  const close = (): void => {
    onDone({ completed: false, visited: visited.current });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "ArrowRight" && !event.shiftKey) {
      event.preventDefault();
      goNext();
      return;
    }
    if (event.key === "ArrowLeft" && !event.shiftKey) {
      event.preventDefault();
      if (index > 0) goBack();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const end = items[items.length - 1];
    if (first === undefined || end === undefined) return;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === event.currentTarget || !event.currentTarget.contains(active)) {
        event.preventDefault();
        end.focus();
      }
    } else if (active === end || active === event.currentTarget || !event.currentTarget.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="tour-root">
      {layout.highlight === undefined ? (
        <div className="tour-scrim" aria-hidden="true" />
      ) : (
        <div
          className="tour-highlight"
          aria-hidden="true"
          style={{
            left: layout.highlight.left,
            top: layout.highlight.top,
            width: layout.highlight.width,
            height: layout.highlight.height,
          }}
        />
      )}
      <div
        ref={tooltipRef}
        className="tour-tooltip"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        style={{ left: layout.tooltip.left, top: layout.tooltip.top }}
        onKeyDown={onKeyDown}
      >
        <div className="tour-meta">
          <span className="label">{label}</span>
          <span className="label tour-count">
            {index + 1} / {steps.length}
          </span>
        </div>
        <h2 id="tour-title" className="tour-title">
          {step.title}
        </h2>
        <p id="tour-body" className="small tour-body">
          {step.body}
        </p>
        <div className="tour-actions">
          <button type="button" className="btn sm ghost" onClick={close}>
            Skip
          </button>
          <span className="tour-spacer" />
          <button type="button" className="btn sm" onClick={goBack} disabled={index === 0}>
            Back
          </button>
          <button type="button" className="btn sm primary" onClick={goNext}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
