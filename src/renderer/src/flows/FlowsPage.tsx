import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import type { FlowRunSummary } from "../../../shared/flows/runs.js";
import {
  capitalize,
  formatDuration,
  formatRunDate,
  jumpToNode,
  layoutFlowTree,
  nodeViewStates,
  pieceColor,
  stepRunIndex,
  type NodeViewState,
} from "../../../shared/flows/viewer.js";
import { Icon } from "../Icons";
import { CompareView } from "./CompareView";
import { TimelineView } from "./TimelineView";
import { TreeView } from "./TreeView";
import { useFlowPlayback } from "./useFlowPlayback";
import { useFlowRun, useFlowRuns, useRunPictures } from "./useFlowRuns";
import "./flows.css";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function runMetaParts(run: FlowRunSummary): readonly string[] {
  if (run.broken) return [];
  return [
    `${run.steps} ${run.steps === 1 ? "step" : "steps"}`,
    formatDuration(run.took_ms),
    formatRunDate(run.recorded),
  ];
}

function runMeta(run: FlowRunSummary): string {
  if (run.broken) return "Could not read this run";
  return runMetaParts(run).join(" · ");
}

function RunMeta({ run }: { readonly run: FlowRunSummary }) {
  if (run.broken) return <span className="fr-run-meta">Could not read this run</span>;
  const [steps = "", duration = "", date = ""] = runMetaParts(run);
  return (
    <span className="fr-run-meta">
      <span>{steps}</span>{" · "}
      <span>{duration}</span>{" · "}
      <span className="fr-run-date">{date}</span>
    </span>
  );
}

export function FlowsPage({
  onBack,
  recordingRuns,
}: {
  readonly onBack: () => void;
  readonly recordingRuns: boolean;
}) {
  const list = useFlowRuns();
  const [selectedId, setSelectedId] = useState<string>();
  const [tab, setTab] = useState<"timeline" | "tree">("timeline");
  const [compare, setCompare] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [refreshKey, setRefreshKey] = useState(0);

  const effectiveId =
    selectedId !== undefined && list.runs.some((run) => run.id === selectedId)
      ? selectedId
      : list.runs[0]?.id;
  const selectedSummary = list.runs.find((run) => run.id === effectiveId);
  const runLoad = useFlowRun(effectiveId, refreshKey);
  const run = runLoad.state.kind === "ready" ? runLoad.state.run : undefined;
  const source = runLoad.state.kind === "ready" ? runLoad.state.source : "local";

  useEffect(() => {
    if (!compare) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setCompare(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compare]);

  const selectRun = (id: string): void => {
    setSelectedId(id);
    setCompare(false);
    setActionError(undefined);
    setConfirmRemoveId(undefined);
  };

  const refreshAll = async (): Promise<void> => {
    await list.refresh();
    setRefreshKey((value) => value + 1);
  };

  const removeRun = async (id: string): Promise<void> => {
    setActionError(undefined);
    try {
      const result = await window.ghosthands.flowRuns.remove(id);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setConfirmRemoveId(undefined);
      setSelectedId(undefined);
      await list.refresh();
      setRefreshKey((value) => value + 1);
    } catch (cause) {
      setActionError(`Could not remove this run: ${errorText(cause)} Try again.`);
    }
  };

  const stepRun = (delta: number): void => {
    if (list.runs.length === 0) return;
    const currentIndex = Math.max(
      0,
      list.runs.findIndex((entry) => entry.id === effectiveId),
    );
    const nextIndex = stepRunIndex(currentIndex, delta, list.runs.length);
    const next = list.runs[nextIndex];
    if (next !== undefined) selectRun(next.id);
  };

  const moveTab = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    let next: "timeline" | "tree" | undefined;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      next = tab === "timeline" ? "tree" : "timeline";
    } else if (event.key === "Home") next = "timeline";
    else if (event.key === "End") next = "tree";
    else return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`fr-tab-${next}`)?.focus();
  };

  const ready = runLoad.state.kind === "ready" && run !== undefined && !compare;

  return (
    <section className="fr-page" aria-label="Flow runs">
      <header className="fr-top">
        <div className="fr-top-title">
          <button type="button" className="fr-back" aria-label="Back to canvas" title="Back to canvas" onClick={onBack}>
            <Icon name="back" size="sm" />
          </button>
          <h1>Flow runs</h1>
        </div>
        {ready && (
          <div className="fr-run-head">
            <span className="fr-flow-title">{run.flow.title}</span>
            <span className="fr-chip mono">{run.id}</span>
            {source === "example" && <span className="fr-chip">Example</span>}
            <span className="fr-run-goal-top" title={run.task.goal}>
              {run.task.goal}
            </span>
            <span className="fr-run-header-sub">
              {run.device.name} · {formatRunDate(run.recorded)}
            </span>
          </div>
        )}
        <div className="fr-top-actions">
          {ready && (
            <>
              <div className="fr-tabs" role="tablist" aria-label="View">
                <button
                  type="button"
                  role="tab"
                  id="fr-tab-timeline"
                  aria-selected={tab === "timeline"}
                  aria-controls="fr-panel-timeline"
                  tabIndex={tab === "timeline" ? 0 : -1}
                  className={tab === "timeline" ? "selected" : ""}
                  onKeyDown={moveTab}
                  onClick={() => setTab("timeline")}
                >
                  Timeline
                </button>
                <button
                  type="button"
                  role="tab"
                  id="fr-tab-tree"
                  aria-selected={tab === "tree"}
                  aria-controls="fr-panel-tree"
                  tabIndex={tab === "tree" ? 0 : -1}
                  className={tab === "tree" ? "selected" : ""}
                  onKeyDown={moveTab}
                  onClick={() => setTab("tree")}
                >
                  Tree
                </button>
              </div>
              <button type="button" className="fr-btn" aria-pressed={false} onClick={() => setCompare(true)}>
                Compare runs
              </button>
              {source === "local" && (
                <>
                  {confirmRemoveId === run.id ? (
                    <>
                      <button type="button" className="fr-btn danger" onClick={() => void removeRun(run.id)}>
                        Confirm remove
                      </button>
                      <button type="button" className="fr-btn" onClick={() => setConfirmRemoveId(undefined)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="fr-btn" onClick={() => setConfirmRemoveId(run.id)}>
                      Remove run
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {compare && (
            <button type="button" className="fr-btn" onClick={() => setCompare(false)}>
              Back to replay
            </button>
          )}
        </div>
      </header>
      <div className="fr-root">
        <aside className="fr-runs-panel" aria-label="Recorded runs">
          <div className="fr-panel-head">
            <div className="fr-panel-head-row">
              <h2 className="fr-panel-title">Runs</h2>
              <button type="button" className="fr-btn-tiny" title="Refresh runs" onClick={() => void refreshAll()}>
                Refresh
              </button>
            </div>
            {recordingRuns && <span className="fr-chip good fr-recording-chip">Recording runs is on</span>}
          </div>
          <label className="fr-run-select-wrap">
            <span className="fr-label">Run</span>
            <select
              className="fr-run-select"
              value={effectiveId ?? ""}
              onChange={(event) => selectRun(event.target.value)}
            >
              {list.runs.map((entry) => (
                <option key={entry.id} value={entry.id} title={entry.id}>
                  {entry.broken ? `Broken run · ${entry.id}` : `${entry.goal} · ${entry.id} · ${runMeta(entry)}`}
                </option>
              ))}
            </select>
          </label>
          {list.error !== undefined && (
            <div className="fr-error-box" role="alert">
              <p>{list.error}</p>
              <button type="button" className="fr-btn-tiny" onClick={() => void refreshAll()}>
                Try again
              </button>
            </div>
          )}
          {list.loading && list.runs.length === 0 ? (
            <p className="fr-muted fr-panel-note">Reading flow runs.</p>
          ) : list.runs.length === 0 ? (
            <div className="fr-empty-panel">
              <p>No flow runs yet.</p>
              <p className="fr-muted">
                Run a flow in Ghosthands, or copy a run folder into the flow-runs folder, then refresh.
              </p>
              <button type="button" className="fr-btn" onClick={() => void refreshAll()}>
                Refresh
              </button>
            </div>
          ) : (
            <div className="fr-run-list">
              {list.runs.map((entry) => {
                const selected = !compare && entry.id === effectiveId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`fr-run-item${selected ? " selected" : ""}`}
                    aria-current={selected ? "true" : undefined}
                    title={entry.broken ? entry.error : entry.goal}
                    onClick={() => selectRun(entry.id)}
                  >
                    <span className="fr-run-goal">{entry.broken ? "Broken run" : entry.goal}</span>
                    <span className="fr-run-id" title={entry.id}>{entry.id}</span>
                    <span className="fr-run-sub">
                      <span className={`fr-run-state${entry.broken ? " is-broken" : ""}`}>
                        {entry.broken ? "Broken" : capitalize(entry.state.replaceAll("_", " "))}
                      </span>
                      {entry.source === "example" && <span className="fr-run-example">Example</span>}
                      <RunMeta run={entry} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {!recordingRuns && !list.runs.some((entry) => entry.source === "local") && (
            <p className="fr-record-hint fr-muted">Turn on Record runs in Settings to see your own runs here.</p>
          )}
          {actionError !== undefined && (
            <p className="fr-error" role="alert">
              {actionError}
            </p>
          )}
          <div className="fr-legend" aria-label="Event colours">
            <span className="fr-label">Event colours</span>
            <div className="fr-legend-grid">
              {(run === undefined ? [] : collectPieces(run)).map((piece) => (
                <div key={piece.id} className="fr-legend-item" title={piece.title}>
                  <span className="fr-swatch" style={{ background: pieceColor(piece.piece) }} />
                  <span>{piece.title}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <main className="fr-main">
          {compare ? (
            <CompareView
              runs={list.runs}
              onOpenRun={(id) => {
                setCompare(false);
                selectRun(id);
              }}
            />
          ) : runLoad.state.kind === "ready" && run !== undefined ? (
            <FlowRunView key={`${source}:${run.id}`} run={run} tab={tab} onStepRun={stepRun} />
          ) : runLoad.state.kind === "error" ? (
            <div className="fr-state-box" role="alert">
              <h2>This run cannot be shown</h2>
              <p>{runLoad.state.error}</p>
              <div className="fr-state-actions">
                <button type="button" className="fr-btn" onClick={() => runLoad.reload()}>
                  Try again
                </button>
                {selectedSummary?.source === "local" && effectiveId !== undefined && (
                  <>
                    {confirmRemoveId === effectiveId ? (
                      <>
                        <button type="button" className="fr-btn danger" onClick={() => void removeRun(effectiveId)}>
                          Confirm remove
                        </button>
                        <button type="button" className="fr-btn" onClick={() => setConfirmRemoveId(undefined)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" className="fr-btn" onClick={() => setConfirmRemoveId(effectiveId)}>
                        Remove broken run
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="fr-state-box">
              {list.runs.length === 0 && !list.loading ? (
                <>
                  <h2>Flow runs</h2>
                  <p>No flow runs yet. Runs appear here when flows run in Ghosthands.</p>
                  <p className="fr-muted">
                    The example runs in the app list are read-only. Copy a run folder with a run.json into the flow-runs
                    folder in the app's data folder to add your own.
                  </p>
                </>
              ) : (
                <p className="fr-muted">Reading the run.</p>
              )}
            </div>
          )}
        </main>
      </div>
    </section>
  );
}

function FlowRunView({
  run,
  tab,
  onStepRun,
}: {
  readonly run: Recording;
  readonly tab: "timeline" | "tree";
  readonly onStepRun: (delta: number) => void;
}) {
  const [highlightChoice, setHighlightChoice] = useState<number>();
  const [pinnedChoice, setPinnedChoice] = useState<number>();
  const playback = useFlowPlayback(run, false);
  const pictures = useRunPictures(run);
  const treeLayout = useMemo(() => layoutFlowTree(run.flow), [run]);
  const states: ReadonlyMap<string, NodeViewState> = useMemo(
    () => nodeViewStates(run, playback.eventIndex),
    [run, playback.eventIndex],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      const element = target instanceof Element ? target : null;
      const isSpaceOrEnter = event.key === " " || event.key === "Spacebar" || event.key === "Enter";
      const interactive =
        element?.closest(
          "button, a, input, select, textarea, [role='tab'], [contenteditable=''], [contenteditable='true']",
        ) !== null ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (isSpaceOrEnter) {
        if (interactive) return;
        if (event.key === "Enter") return;
        event.preventDefault();
        if (!event.repeat) playback.togglePlay();
        return;
      }
      const usesArrows =
        element?.closest("input, select, textarea, [contenteditable=''], [contenteditable='true']") !== null ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        element?.closest("[role='tab'], [role='listbox'], [role='menu'], [role='slider']") !== null;
      const isArrow = event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "ArrowDown";
      if (usesArrows && (isArrow || event.key === "Home" || event.key === "End")) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        playback.stepEvent(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        playback.stepEvent(1);
      } else if (event.key === "Home") {
        event.preventDefault();
        playback.firstEvent();
      } else if (event.key === "End") {
        event.preventDefault();
        playback.lastEvent();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        onStepRun(-1);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        onStepRun(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const jump = (nodeId: string): void => {
    const index = jumpToNode(run, nodeId, playback.eventIndex);
    if (index !== undefined) playback.selectEvent(index);
  };

  return (
    <div
      className="fr-tabpanel"
      role="tabpanel"
      id={`fr-panel-${tab}`}
      aria-labelledby={`fr-tab-${tab}`}
    >
      {tab === "timeline" ? (
        <TimelineView
          run={run}
          playback={playback}
          pictures={pictures}
          highlightChoice={highlightChoice}
          onHighlightChoice={setHighlightChoice}
        />
      ) : (
        <TreeView
          run={run}
          playback={playback}
          pictures={pictures}
          states={states}
          layout={treeLayout}
          highlightChoice={highlightChoice}
          onHighlightChoice={setHighlightChoice}
          pinnedChoice={pinnedChoice}
          onPinChoice={setPinnedChoice}
          onJumpNode={jump}
        />
      )}
    </div>
  );
}

function collectPieces(run: Recording): { id: string; piece: string; title: string }[] {
  const items: { id: string; piece: string; title: string }[] = [];
  const walk = (node: typeof run.flow.root): void => {
    const children = node.children ?? [];
    if (children.length === 0) items.push({ id: node.id, piece: node.piece, title: node.title });
    for (const child of children) walk(child);
  };
  walk(run.flow.root);
  return items;
}
