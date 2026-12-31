import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useFloating } from "../floating";
import { Icon } from "../Icons";
import type { Surface, SurfaceAction, SurfaceActionGroup } from "../surfaces/contract";
import { useSurfaceServices } from "../surfaces/services";
import { InlinePermissionPrompt } from "./InlinePrompt";
import type { ResizeEdge } from "./layout";
import { panelHeaderMode } from "./panelHeader";

export type { PanelMany, PanelPrompt, PanelSourceTarget } from "../surfaces/services";

const RESIZE_EDGES: readonly ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
const RESIZE_EDGE_LABELS: Readonly<Record<ResizeEdge, string>> = {
  n: "top",
  s: "bottom",
  e: "right",
  w: "left",
  ne: "top right",
  nw: "top left",
  se: "bottom right",
  sw: "bottom left",
};

interface ActionEntry {
  readonly key: string;
  readonly group?: SurfaceActionGroup;
  readonly actions: readonly SurfaceAction[];
}

function groupActions(actions: readonly SurfaceAction[] | undefined): readonly ActionEntry[] {
  const entries: { key: string; group?: SurfaceActionGroup; actions: SurfaceAction[] }[] = [];
  for (const action of actions ?? []) {
    const group = action.group;
    if (group === undefined) {
      entries.push({ key: action.id, actions: [action] });
      continue;
    }
    const last = entries[entries.length - 1];
    if (last !== undefined && last.group?.id === group.id) last.actions.push(action);
    else entries.push({ key: `group-${group.id}`, group, actions: [action] });
  }
  return entries;
}

function ActionButton({ action }: { readonly action: SurfaceAction }) {
  if (action.control !== undefined) return <Fragment key={action.id}>{action.control}</Fragment>;
  return (
    <button
      key={action.id}
      type="button"
      className={`panel-ctl${action.className === undefined ? "" : ` ${action.className}`}`}
      aria-label={action.label}
      title={action.title ?? action.label}
      data-usage={action.usage}
      {...(action.pressed === undefined ? {} : { "aria-pressed": action.pressed })}
      onClick={(event) => {
        event.stopPropagation();
        action.onClick?.();
      }}
    >
      {action.icon}
    </button>
  );
}

function renderAction(action: SurfaceAction): ReactNode {
  return <ActionButton key={action.id} action={action} />;
}

function statusLabel(panel: ReturnType<Surface["usePanel"]>): string {
  return panel.status.kind === "live" ? "Live" : panel.status.label;
}

/** One panel on the canvas: the same frame around every surface. */
export function PanelFrame({ surface }: { readonly surface: Surface }) {
  const services = useSurfaceServices();
  const canvasPanel = services.panel;
  const screen = canvasPanel.screen;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelSize, setPanelSize] = useState<{ readonly width: number; readonly height: number }>();
  const panelRef = useRef<HTMLElement>(null);
  const settingsWrapRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useFloating(settingsOpen, settingsWrapRef, settingsMenuRef, "bottom");

  // A panel counts as small by its rendered size, so the selected tag stays on roomy panels
  // even when they fill a single grid cell of a small grid.
  const isSmall = panelSize !== undefined && (panelSize.width < 250 || panelSize.height < 170);

  useEffect(() => {
    const element = panelRef.current;
    if (element === null) return;
    const measure = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setPanelSize((previous) =>
        previous !== undefined && previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  // Keyed by panel and surface in the canvas, so a change of surface remounts this frame.
  const panel = surface.usePanel({
    panelId: canvasPanel.id,
    screen,
    selected: services.selected,
    small: isSmall,
    closeSettings,
  });

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (settingsWrapRef.current?.contains(target) !== true) setSettingsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  const startMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest("button, a, input, select, [data-no-drag]") !== null) return;
    services.onSelect(canvasPanel.id);
    services.onMoveStart(canvasPanel.id, event);
  };

  const entries = groupActions(panel.actions);
  const label = statusLabel(panel);
  const statusOpen = panel.status.kind === "warning" ? panel.status.onOpen : undefined;
  const statusContent = (
    <>
      <span className="dot" aria-hidden="true" />
      <span className="panel-status-text">{label}</span>
    </>
  );
  const control = panel.control;
  const controlText =
    control.by === "agent" && control.agent !== undefined
      ? `${control.agent.name} has control`
      : control.by === "you"
        ? "You have control"
        : "No one has control";

  const panelClass = [
    "canvas-panel",
    panel.className ?? "",
    services.selected ? "is-selected" : "",
    isSmall ? "is-small" : "",
    `head-${panelHeaderMode(panelSize?.width ?? 9999)}`,
    services.dragging ? "is-dragging" : "",
    services.many?.onBroadcast !== undefined || services.game !== undefined ? "takes-input" : "",
  ]
    .filter((part) => part !== "")
    .join(" ");

  return (
    <section
      ref={panelRef}
      className={panelClass}
      style={services.style}
      aria-label={`${panel.title}${panel.subtitle === undefined || panel.subtitle === "" ? "" : `, ${panel.subtitle}`}`}
      data-panel-id={canvasPanel.id}
      onPointerDown={() => services.onSelect(canvasPanel.id)}
    >
      {services.selected && !isSmall && <span className="panel-selected-tag">Selected</span>}
      {services.selected && isSmall && <span className="panel-selected-dot" aria-hidden="true" />}

      <header className="panel-head">
        <div className="panel-grab" onPointerDown={startMove} title="Drag to move this panel">
          {panel.tick !== undefined && (
            <input
              type="checkbox"
              className="panel-tick"
              aria-label={panel.tick.label}
              checked={panel.tick.checked}
              onChange={panel.tick.onChange}
            />
          )}
          <span
            className="panel-device-icon"
            aria-hidden="true"
            style={panel.color === undefined ? undefined : { color: panel.color }}
          >
            {panel.icon}
          </span>
          <span
            className="panel-title"
            data-long={panel.title.length > 18 ? "true" : undefined}
            title={
              panel.titleTooltip ??
              (panel.subtitle === undefined || panel.subtitle === "" ? panel.title : `${panel.title} · ${panel.subtitle}`)
            }
          >
            {panel.title}
          </span>
          {panel.subtitle !== undefined && panel.subtitle !== "" && (
            <span className="panel-subtitle">{panel.subtitle}</span>
          )}
          {statusOpen !== undefined ? (
            <button
              type="button"
              className={`panel-status is-${panel.status.kind}`}
              title={label}
              onClick={(event) => {
                event.stopPropagation();
                statusOpen();
              }}
            >
              {statusContent}
            </button>
          ) : (
            <span className={`panel-status is-${panel.status.kind}`} role="status" title={label}>
              {statusContent}
            </span>
          )}
          <span className="panel-control-chip" role="status" title={controlText}>
            {control.by === "agent" && control.agent !== undefined && (
              <span
                className="swatch"
                aria-hidden="true"
                style={{ background: `var(--agent-${control.agent.slot})` }}
              />
            )}
            {controlText}
          </span>
          {(panel.chips ?? []).map((chip) => {
            const chipClass = chip.tone === "warning" ? "panel-doctor-chip" : "panel-share-chip";
            const chipContent = (
              <>
                {chip.live === true && <span className="dot live" aria-hidden="true" />}
                {chip.icon}
                {chip.text}
              </>
            );
            return chip.onClick === undefined ? (
              <span key={chip.id} className={chipClass} title={chip.title}>
                {chipContent}
              </span>
            ) : (
              <button
                key={chip.id}
                type="button"
                className={chipClass}
                title={chip.title}
                data-usage={chip.usage}
                onClick={(event) => {
                  event.stopPropagation();
                  chip.onClick?.();
                }}
              >
                {chipContent}
              </button>
            );
          })}
        </div>

        <div className="panel-head-right">
          <div className="panel-active-icons" aria-hidden="true">
            {(panel.indicators ?? []).map((indicator) => (
              <span
                key={indicator.id}
                className={indicator.live === true ? "panel-active-icon live" : "panel-active-icon"}
                title={indicator.title}
              >
                {indicator.icon}
              </span>
            ))}
          </div>

          <div className="panel-controls">
            {entries.map((entry) =>
              entry.group === undefined ? (
                entry.actions[0] === undefined ? null : renderAction(entry.actions[0])
              ) : (
                <div
                  key={entry.key}
                  className={entry.group.className ?? "panel-action-group"}
                  role="group"
                  aria-label={entry.group.label}
                >
                  {entry.actions.map(renderAction)}
                </div>
              ),
            )}

            <div className="panel-settings-wrap" ref={settingsWrapRef}>
              <button
                type="button"
                className="panel-ctl"
                aria-label="Panel settings"
                title="Panel settings"
                aria-haspopup="dialog"
                aria-expanded={settingsOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!settingsOpen) panel.onSettingsOpen?.();
                  setSettingsOpen((open) => !open);
                }}
              >
                <Icon name="sliders" size="sm" />
              </button>
              {settingsOpen && (
                <div
                  ref={settingsMenuRef}
                  popover="manual"
                  className="panel-popover panel-settings-popover"
                  role="dialog"
                  aria-label="Panel settings"
                >
                  {panel.control.onAgentsAllowed !== undefined && (
                    <label className="pop-row pop-toggle">
                      <span className="pop-row-main">
                        <Icon name="shield" size="sm" />
                        <span>Agents allowed</span>
                      </span>
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={panel.control.agentsAllowed}
                        onChange={(event) => {
                          panel.control.onAgentsAllowed?.(event.target.checked);
                        }}
                      />
                      <span className="switch" />
                    </label>
                  )}
                  {panel.settings}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            className="panel-ctl panel-close-ctl"
            aria-label="Close panel"
            title={panel.closing}
            onClick={(event) => {
              event.stopPropagation();
              panel.onClose();
            }}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
      </header>

      <div className="panel-body" ref={bodyRef}>
        {panel.body}
        {services.inlinePrompts.map((entry, index) => (
          <InlinePermissionPrompt
            key={entry.prompt.id}
            prompt={entry.prompt}
            point={entry.point}
            bodyRef={bodyRef}
            turn={panel.turn ?? 0}
            stackIndex={index}
            onAnswer={services.onAnswerPrompt}
          />
        ))}
      </div>

      {RESIZE_EDGES.map((edge) => (
        <span
          key={edge}
          className={`panel-resize edge-${edge}`}
          role="separator"
          aria-label={`Resize panel from the ${RESIZE_EDGE_LABELS[edge]}`}
          title="Drag to resize"
          data-no-drag="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.stopPropagation();
            services.onSelect(canvasPanel.id);
            services.onResizeStart(canvasPanel.id, event, edge);
          }}
        />
      ))}
    </section>
  );
}
