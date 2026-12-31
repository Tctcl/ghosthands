import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import {
  OLD_PAGE_TEXT,
  PLAYBACK_SPEEDS,
  TREE_MAX_SCALE,
  TREE_MIN_SCALE,
  autoTreeView,
  buildRounds,
  centerTreeOnNode,
  eventNodeTitle,
  eventStatus,
  fitTreeView,
  formatDuration,
  keepTreeNodeVisible,
  pieceColor,
  roundOf,
  type NodeViewState,
  type TreeLayout,
  type TreeViewTransform,
} from "../../../shared/flows/viewer.js";
import { AlwaysOnBase, EventDetails, PhonePicture, PieceIcon } from "./Shared";
import type { RunPictures } from "./useFlowRuns";
import type { PlaybackController } from "./useFlowPlayback";
import { useElementSize } from "./useElementSize";

const RESERVED_BOTTOM = 26;

export function TreeView({
  run,
  playback,
  pictures,
  states,
  layout,
  highlightChoice,
  onHighlightChoice,
  pinnedChoice,
  onPinChoice,
  onJumpNode,
}: {
  readonly run: Recording;
  readonly playback: PlaybackController;
  readonly pictures: RunPictures;
  readonly states: ReadonlyMap<string, NodeViewState>;
  readonly layout: TreeLayout;
  readonly highlightChoice: number | undefined;
  readonly onHighlightChoice: (number: number | undefined) => void;
  readonly pinnedChoice: number | undefined;
  readonly onPinChoice: (number: number | undefined) => void;
  readonly onJumpNode: (nodeId: string) => void;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(canvasRef);
  const [viewMode, setViewMode] = useState<"auto" | "fit" | "center" | "free">("fit");
  const [freeView, setFreeView] = useState<TreeViewTransform>();
  const panRef = useRef<{ pointerId: number; x: number; y: number; tx: number; ty: number } | undefined>(undefined);

  const rounds = useMemo(() => buildRounds(run), [run]);
  const selected = run.events[playback.eventIndex];
  const round = selected === undefined ? rounds[0] : roundOf(rounds, selected.round);
  const selectedNodeId = selected?.node;
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height);
  const derivedView =
    viewMode === "fit"
      ? fitTreeView(layout, width, height, RESERVED_BOTTOM)
      : viewMode === "center"
        ? centerTreeOnNode(layout, selectedNodeId ?? layout.rootId, width, height, RESERVED_BOTTOM)
        : autoTreeView(layout, selectedNodeId ?? layout.rootId, width, height, RESERVED_BOTTOM);
  const baseView = viewMode === "free" && freeView !== undefined ? freeView : derivedView;
  const view =
    viewMode === "free"
      ? keepTreeNodeVisible(layout, selectedNodeId ?? layout.rootId, width, height, baseView, RESERVED_BOTTOM)
      : baseView;

  const zoomAt = (clientX: number, clientY: number, factor: number): void => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const nextScale = Math.max(TREE_MIN_SCALE, Math.min(TREE_MAX_SCALE, view.scale * factor));
    if (nextScale === view.scale) return;
    const wx = (px - view.tx) / view.scale;
    const wy = (py - view.ty) / view.scale;
    setViewMode("free");
    setFreeView({ scale: nextScale, tx: px - wx * nextScale, ty: py - wy * nextScale });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const factor = Math.exp(-event.deltaY * unit * 0.0015);
      zoomAt(event.clientX, event.clientY, factor);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  });

  const zoomBy = (factor: number): void => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const rect = canvas.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  };

  const fit = (): void => {
    setFreeView(undefined);
    setViewMode("fit");
  };

  const readable = (): void => {
    setFreeView(undefined);
    setViewMode("center");
  };

  const startPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest("button, .fr-always") !== null) return;
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      tx: view.tx,
      ty: view.ty,
    };
    setViewMode("free");
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail if the pointer already ended; panning still works.
    }
  };

  const movePan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current;
    if (pan === undefined || pan.pointerId !== event.pointerId) return;
    setFreeView({ scale: view.scale, tx: pan.tx + (event.clientX - pan.x), ty: pan.ty + (event.clientY - pan.y) });
    setViewMode("free");
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current;
    if (pan === undefined || pan.pointerId !== event.pointerId) return;
    panRef.current = undefined;
  };

  const jump = (nodeId: string): void => {
    onJumpNode(nodeId);
  };

  const status = selected === undefined ? undefined : eventStatus(selected);

  return (
    <div className="fr-tree-view">
      <div className="fr-replay">
        <div className="fr-tree-panel">
          <div className="fr-tree-toolbar">
            <div className="fr-tree-toolbar-left">
              <span className="fr-label">Flow tree</span>
              <span className="fr-tree-flow-name">{run.flow.title}</span>
            </div>
            <div className="fr-tree-actions">
              <button type="button" className="fr-btn-tiny" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
                −
              </button>
              <span className="fr-zoom-level">{Math.round(view.scale * 100)}%</span>
              <button type="button" className="fr-btn-tiny" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.2)}>
                +
              </button>
              <button type="button" className="fr-btn-tiny" title="Fit the tree in the canvas" onClick={fit}>
                Fit
              </button>
              <button type="button" className="fr-btn-tiny" title="Center on the active piece" onClick={readable}>
                Center
              </button>
            </div>
          </div>
          {round?.oldPage === true && selected !== undefined && (
            <div className="fr-canvas-alert" role="status">
              <span className="fr-alert-badge">Old page · Round {selected.round}</span>
              <span>{OLD_PAGE_TEXT}</span>
            </div>
          )}
          <div
            className="fr-canvas"
            ref={canvasRef}
            onPointerDown={startPan}
            onPointerMove={movePan}
            onPointerUp={endPan}
            onPointerCancel={endPan}
          >
            <div
              className="fr-world"
              style={{
                width: `${layout.width}px`,
                height: `${layout.height}px`,
                transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
              }}
            >
              <svg
                className="fr-edges"
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                aria-hidden="true"
              >
                {layout.edges.map((edge) => {
                  const toState = states.get(edge.to);
                  const fromState = states.get(edge.from);
                  const active = toState?.onPath === true && toState.status !== "quiet";
                  const quiet = toState?.status === "quiet";
                  return (
                    <path
                      key={`${edge.from}-${edge.to}`}
                      d={edge.path}
                      className={`fr-edge${active ? " active" : ""}${quiet || fromState?.status === "quiet" ? " quiet" : ""}`}
                    />
                  );
                })}
                {layout.nodes.map((node) => (
                  <g key={`port-${node.id}`}>
                    {node.parentId !== undefined && (
                      <circle
                        cx={node.x}
                        cy={node.y + node.height / 2}
                        r={4}
                        className={`fr-port${states.get(node.id)?.onPath === true ? " active" : ""}${states.get(node.id)?.status === "quiet" ? " quiet" : ""}`}
                      />
                    )}
                    {node.childIds.length > 0 && (
                      <circle
                        cx={node.x + node.width}
                        cy={node.y + node.height / 2}
                        r={4}
                        className={`fr-port${states.get(node.id)?.onPath === true ? " active" : ""}`}
                      />
                    )}
                  </g>
                ))}
              </svg>
              <div className="fr-nodes">
                {layout.nodes.map((node) => {
                  const state = states.get(node.id);
                  const quiet = state?.status === "quiet";
                  const classes = [
                    "fr-node",
                    quiet ? "is-quiet" : "",
                    state?.onPath === true ? "is-on-path" : "",
                    state?.status === "active" ? "is-active" : "",
                    state?.status === "finished" ? "is-finished" : "",
                    state?.status === "upcoming" ? "is-upcoming" : "",
                    state?.oldPage === true ? "is-old-page" : "",
                  ]
                    .filter((value) => value !== "")
                    .join(" ");
                  return (
                    <button
                      key={node.id}
                      type="button"
                      className={classes}
                      style={{
                        left: `${node.x}px`,
                        top: `${node.y}px`,
                        width: `${node.width}px`,
                        height: `${node.height}px`,
                      }}
                      disabled={quiet}
                      title={`${node.title}: ${node.about}${state?.liveText !== undefined && state.liveText !== "" ? ` · ${state.liveText}` : ""}`}
                      onClick={() => jump(node.id)}
                    >
                      <span className="fr-node-top">
                        <span className="fr-node-icon" style={{ color: pieceColor(node.piece) }}>
                          <PieceIcon piece={node.piece} />
                        </span>
                        <span className="fr-node-title">{node.title}</span>
                      </span>
                      {node.about !== "" && (
                        <span className="fr-node-about" title={node.about}>
                          {node.about}
                        </span>
                      )}
                      <span className={`fr-node-live${state?.oldPage === true ? " is-old" : ""}`}>
                        {state?.liveText ?? ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="fr-canvas-hint" aria-hidden="true">
              Drag to pan · scroll to zoom
            </div>
            <AlwaysOnBase compact overlay />
          </div>
        </div>

        <aside className="fr-inspector" aria-label="Selected event">
          <div className="fr-phone-stage">
            <PhonePicture
              run={run}
              rounds={rounds}
              round={round}
              selectedIndex={playback.eventIndex}
              pictures={pictures}
              highlightChoice={highlightChoice}
            />
          </div>
          {selected === undefined || round === undefined ? (
            <p className="fr-muted fr-empty-note">This run has no events.</p>
          ) : (
            <>
              <div className="fr-event-head">
                <span className="fr-event-dot" style={{ background: pieceColor(selected.piece) }} aria-hidden="true" />
                <div className="fr-event-head-main">
                  <div className="fr-event-title">{eventNodeTitle(run, selected.node)}</div>
                  <div className="fr-event-sub">
                    Round {selected.round} · event {playback.eventIndex + 1} of {run.events.length} · starts at{" "}
                    {formatDuration(selected.at_ms)}
                  </div>
                </div>
                {status !== undefined && (
                  <span className={`fr-status-chip${status.tone === "good" ? " good" : status.tone === "warn" ? " warn" : ""}`}>
                    {status.text}
                  </span>
                )}
              </div>
              <EventDetails
                run={run}
                selectedIndex={playback.eventIndex}
                highlightChoice={highlightChoice}
                onHighlightChoice={onHighlightChoice}
                pinnedChoice={pinnedChoice}
                onPinChoice={onPinChoice}
              />
            </>
          )}
        </aside>
      </div>

      <footer className="fr-transport" aria-label="Playback controls">
        <div className="fr-transport-controls">
          <button
            type="button"
            className="fr-tbtn"
            aria-label="Previous event"
            title="Previous event (left arrow)"
            disabled={playback.eventIndex <= 0}
            onClick={() => playback.stepEvent(-1)}
          >
            ‹
          </button>
          <button type="button" className="fr-tbtn fr-play-btn" aria-label={playback.playing ? "Pause" : "Play"} title={playback.playing ? "Pause (space)" : "Play (space)"} onClick={playback.togglePlay}>
            {playback.playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            className="fr-tbtn"
            aria-label="Next event"
            title="Next event (right arrow)"
            disabled={playback.eventIndex >= run.events.length - 1}
            onClick={() => playback.stepEvent(1)}
          >
            ›
          </button>
          <label className="fr-speed-wrap">
            <span className="fr-label">Speed</span>
            <select
              className="fr-speed-select"
              aria-label="Playback speed"
              value={playback.speed}
              onChange={(event) => {
                const value = Number(event.target.value);
                playback.setSpeed(Number.isFinite(value) && value > 0 ? value : 1);
              }}
            >
              {PLAYBACK_SPEEDS.map((speed) => (
                <option key={speed} value={speed}>
                  {speed}×
                </option>
              ))}
            </select>
          </label>
          {selected !== undefined && (
            <span className="fr-event-counter">
              Event {playback.eventIndex + 1} of {run.events.length} · Round {selected.round}
            </span>
          )}
        </div>
        <div className="fr-scrubber-wrap">
          <div className="fr-scrubber" aria-label="Events by round">
            {rounds.map((item) => (
              <div key={item.round} className={`fr-round-seg${item.oldPage ? " old-page" : ""}`} style={{ flexGrow: item.events.length, flexBasis: 0 }}>
                <div className="fr-round-head">
                  <span className="fr-round-label">Round {item.round}</span>
                  {item.oldPage && <span className="fr-round-old">Old page</span>}
                </div>
                <div className="fr-round-ticks">
                  {item.events.map((entry) => {
                    const piece = entry.event.piece;
                    const title = eventNodeTitle(run, entry.event.node);
                    const label = `Round ${item.round}, ${title}, event ${entry.index + 1} of ${run.events.length}`;
                    return (
                      <button
                        key={entry.index}
                        type="button"
                        className={`fr-tick-btn${entry.index === playback.eventIndex ? " selected" : ""}`}
                        style={{ background: pieceColor(piece) }}
                        aria-label={label}
                        title={label}
                        onClick={() => playback.selectEvent(entry.index)}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
