import { useMemo, useState } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import type { FlowRunSummary } from "../../../shared/flows/runs.js";
import {
  buildRounds,
  capitalize,
  cleanActionText,
  compareRuns,
  defaultComparePairFromSummaries,
  formatDuration,
  formatRunDate,
  formatShare,
  roundOf,
  roundPicture,
  type RunStats,
} from "../../../shared/flows/viewer.js";
import { useFlowRun, useRunPictures } from "./useFlowRuns";

function validSummaries(runs: readonly FlowRunSummary[]): readonly (FlowRunSummary & { readonly broken: false })[] {
  return runs.filter((run): run is FlowRunSummary & { readonly broken: false } => !run.broken);
}

function groupsFor(runs: readonly FlowRunSummary[]): Map<string, (FlowRunSummary & { readonly broken: false })[]> {
  const groups = new Map<string, (FlowRunSummary & { readonly broken: false })[]>();
  for (const run of validSummaries(runs)) {
    const list = groups.get(run.goal);
    if (list === undefined) groups.set(run.goal, [run]);
    else list.push(run);
  }
  return groups;
}

export function CompareView({
  runs,
  onOpenRun,
}: {
  readonly runs: readonly FlowRunSummary[];
  readonly onOpenRun: (id: string) => void;
}) {
  const groups = useMemo(() => groupsFor(runs), [runs]);
  const compareGroups = useMemo(
    () => [...groups.entries()].filter(([, list]) => list.length >= 2),
    [groups],
  );
  const initial = useMemo(() => {
    const pair = defaultComparePairFromSummaries(runs);
    if (pair === undefined) return undefined;
    const a = pair[0];
    const b = pair[1];
    if (a.broken || b.broken) return undefined;
    return { goal: a.goal, aId: a.id, bId: b.id };
  }, [runs]);
  const [chosen, setChosen] = useState<{ readonly goal: string; readonly aId: string; readonly bId: string }>();
  const [reloadKey, setReloadKey] = useState(0);
  const chosenGroup = chosen === undefined ? undefined : groups.get(chosen.goal);
  const chosenValid =
    chosen !== undefined &&
    chosen.aId !== chosen.bId &&
    chosenGroup?.some((run) => run.id === chosen.aId) === true &&
    chosenGroup?.some((run) => run.id === chosen.bId) === true;
  const selection = chosenValid ? chosen : initial;
  const goal = selection?.goal;
  const aId = selection?.aId;
  const bId = selection?.bId;

  const runA = useFlowRun(aId, reloadKey);
  const runB = useFlowRun(bId, reloadKey);

  if (compareGroups.length === 0) {
    return (
      <div className="fr-compare">
        <div className="fr-compare-inner">
          <div className="fr-compare-head">
            <div>
              <h2 className="fr-compare-title">Compare two runs</h2>
              <p className="fr-compare-sub">No two runs share the same goal. Record or add another run with the same goal to compare.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentGroup = (goal === undefined ? undefined : groups.get(goal)) ?? compareGroups[0]?.[1] ?? [];
  const sameRun = aId !== undefined && aId === bId;
  const readyA = runA.state.kind === "ready" ? runA.state.run : undefined;
  const readyB = runB.state.kind === "ready" ? runB.state.run : undefined;
  return (
    <div className="fr-compare">
      <div className="fr-compare-inner">
        <div className="fr-compare-head">
          <div>
            <h2 className="fr-compare-title">Compare two runs with the same goal</h2>
            <p className="fr-compare-sub">Goal: {goal}</p>
          </div>
          <div className="fr-compare-pickers">
            {compareGroups.length > 1 && (
              <label className="fr-compare-picker">
                <span className="fr-label">Goal</span>
                <select
                  value={goal ?? ""}
                  onChange={(event) => {
                    const nextGoal = event.target.value;
                    const pair = groups.get(nextGoal)?.slice(0, 2) ?? [];
                    setChosen({ goal: nextGoal, aId: pair[0]?.id ?? "", bId: pair[1]?.id ?? "" });
                  }}
                >
                  {compareGroups.map(([groupGoal]) => (
                    <option key={groupGoal} value={groupGoal}>
                      {groupGoal}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="fr-compare-picker">
              <span className="fr-label">Run A</span>
              <select
                value={aId ?? ""}
                onChange={(event) => {
                  if (goal !== undefined && bId !== undefined) setChosen({ goal, aId: event.target.value, bId });
                }}
              >
                {currentGroup.map((run) => (
                  <option key={run.id} value={run.id} disabled={run.id === bId}>
                    {run.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="fr-compare-picker">
              <span className="fr-label">Run B</span>
              <select
                value={bId ?? ""}
                onChange={(event) => {
                  if (goal !== undefined && aId !== undefined) setChosen({ goal, aId, bId: event.target.value });
                }}
              >
                {currentGroup.map((run) => (
                  <option key={run.id} value={run.id} disabled={run.id === aId}>
                    {run.id}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="fr-compare-note">
          Each column is one single recorded run. These numbers describe two runs, not an average. Wasted marks an action made in
          a round whose own read still saw the old page.
        </div>
        {sameRun && <p className="fr-error" role="alert">Choose two different runs to compare.</p>}
        {runA.state.kind === "error" && (
          <div className="fr-error-box" role="alert">
            <p>{runA.state.error}</p>
            <button type="button" className="fr-btn" onClick={() => setReloadKey((value) => value + 1)}>
              Try again
            </button>
          </div>
        )}
        {runB.state.kind === "error" && (
          <div className="fr-error-box" role="alert">
            <p>{runB.state.error}</p>
            <button type="button" className="fr-btn" onClick={() => setReloadKey((value) => value + 1)}>
              Try again
            </button>
          </div>
        )}
        {runA.state.kind === "loading" || runB.state.kind === "loading" ? (
          <p className="fr-muted">Reading the two runs.</p>
        ) : readyA !== undefined && readyB !== undefined && !sameRun ? (
          <CompareLoaded a={readyA} b={readyB} summaries={runs} onOpenRun={onOpenRun} />
        ) : null}
      </div>
    </div>
  );
}

function CompareLoaded({
  a,
  b,
  summaries,
  onOpenRun,
}: {
  readonly a: Recording;
  readonly b: Recording;
  readonly summaries: readonly FlowRunSummary[];
  readonly onOpenRun: (id: string) => void;
}) {
  const compared = useMemo(() => compareRuns(a, b), [a, b]);
  const sourceOf = (id: string): string => summaries.find((run) => run.id === id)?.source ?? "local";
  const picturesA = useRunPictures(a);
  const picturesB = useRunPictures(b);
  const diffRound = compared.difference?.round;
  return (
    <>
      <div className="fr-compare-grid">
        <CompareCard run={a} stats={compared.a} source={sourceOf(a.id)} onOpen={() => onOpenRun(a.id)} />
        <CompareCard run={b} stats={compared.b} source={sourceOf(b.id)} onOpen={() => onOpenRun(b.id)} />
      </div>
      <section className="fr-compare-diff">
        <div className="fr-diff-top">
          <span className="fr-label">Where they first differ</span>
          {compared.difference !== undefined && <span className="fr-chip">Round {compared.difference.round}</span>}
          {compared.difference === undefined && <span className="fr-chip">Same events</span>}
        </div>
        {compared.difference === undefined ? (
          <p className="fr-diff-main">Both runs followed the same events with the same choices and timings.</p>
        ) : (
          <>
            <p className="fr-diff-main">
              Round {compared.difference.round}: {compared.difference.text}
            </p>
            {compared.difference.extra !== undefined && <p className="fr-diff-extra">{compared.difference.extra}</p>}
          </>
        )}
        {compared.timing !== undefined && <p className="fr-diff-extra">{compared.timing}</p>}
        {diffRound !== undefined && (
          <div className="fr-compare-pictures">
            <ComparePicture run={a} roundNo={diffRound} pictures={picturesA} />
            <ComparePicture run={b} roundNo={diffRound} pictures={picturesB} />
          </div>
        )}
      </section>
    </>
  );
}

function ComparePicture({
  run,
  roundNo,
  pictures,
}: {
  readonly run: Recording;
  readonly roundNo: number;
  readonly pictures: ReturnType<typeof useRunPictures>;
}) {
  const rounds = buildRounds(run);
  const round = roundOf(rounds, roundNo);
  const match = round !== undefined && round.round === roundNo ? round : undefined;
  const picture = match === undefined ? undefined : roundPicture(match);
  const state = picture === undefined ? undefined : pictures.get(picture.picture);
  return (
    <figure className="fr-compare-picture">
      <figcaption>
        {run.id} · Round {roundNo}
      </figcaption>
      {match === undefined ? (
        <p className="fr-muted fr-compare-picture-empty">This run has no round {roundNo}.</p>
      ) : state?.kind === "ready" && state.url !== undefined ? (
        <img src={state.url} alt={`Round ${roundNo} screen from ${run.id}`} />
      ) : state?.kind === "error" ? (
        <p className="fr-muted fr-compare-picture-empty" role="alert">
          {state.message}
        </p>
      ) : picture === undefined ? (
        <p className="fr-muted fr-compare-picture-empty">No picture in this round.</p>
      ) : (
        <p className="fr-muted fr-compare-picture-empty">Reading the picture.</p>
      )}
    </figure>
  );
}

function CompareCard({
  run,
  stats,
  source,
  onOpen,
}: {
  readonly run: Recording;
  readonly stats: RunStats;
  readonly source: string;
  readonly onOpen: () => void;
}) {
  const total = stats.total > 0 ? stats.total : 1;
  const segments = [
    { name: "Reading", ms: stats.readMs, color: "var(--agent-4)" },
    { name: "In models", ms: stats.modelMs, color: "var(--agent-2)" },
    { name: "Acting", ms: stats.actMs, color: "var(--agent-6)" },
    { name: "Other pieces and gaps", ms: stats.checksMs, color: "var(--line)" },
  ];
  return (
    <article className="fr-compare-card">
      <div className="fr-compare-card-head">
        <h3 className="fr-compare-run-id">{run.id}</h3>
        <span className="fr-chip">{capitalize(run.result.state)}</span>
        {source === "example" && <span className="fr-chip">Example</span>}
        <span className="fr-chip">Single run</span>
      </div>
      <p className="fr-detail-lead">
        {capitalize(run.result.state)} in {run.result.steps} steps and {formatDuration(run.result.took_ms)}.
      </p>
      <p className="fr-detail-note">
        Flow: {run.flow.title}. Recorded {formatRunDate(run.recorded)} on {run.device.name}.
      </p>
      <div className="fr-stack-bar" aria-hidden="true">
        {segments.map((segment) =>
          segment.ms <= 0 ? null : (
            <span
              key={segment.name}
              className="fr-stack-seg"
              style={{ width: `${(segment.ms / total) * 100}%`, background: segment.color }}
              title={`${segment.name}: ${formatDuration(segment.ms)} (${formatShare(segment.ms, stats.total)})`}
            />
          ),
        )}
      </div>
      <div className="fr-stack-legend">
        <span><span className="fr-sq" style={{ background: "var(--agent-4)" }} />Reading</span>
        <span><span className="fr-sq" style={{ background: "var(--agent-2)" }} />Models</span>
        <span><span className="fr-sq" style={{ background: "var(--agent-6)" }} />Acting</span>
        <span><span className="fr-sq" style={{ background: "var(--line)" }} />Other</span>
      </div>
      <table className="fr-compare-table">
        <tbody>
          <MetricRow label="Steps" value={String(stats.steps)} />
          <MetricRow label="Total time" value={formatDuration(stats.total)} />
          <MetricRow label="Reading" value={formatDuration(stats.readMs)} pct={formatShare(stats.readMs, stats.total)} />
          <MetricRow
            label="In models"
            value={formatDuration(stats.modelMs)}
            pct={formatShare(stats.modelMs, stats.total)}
            sub={stats.models.map((entry) => `${entry.model} ${formatDuration(entry.ms)}`).join(" · ")}
          />
          <MetricRow label="Acting" value={formatDuration(stats.actMs)} pct={formatShare(stats.actMs, stats.total)} />
          <MetricRow
            label="Other pieces and gaps"
            value={formatDuration(stats.checksMs)}
            pct={formatShare(stats.checksMs, stats.total)}
          />
        </tbody>
      </table>
      <div className={`fr-wasted${stats.wasted.length > 0 ? " warn" : " ok"}`}>
        <div className="fr-wasted-head">
          <span className="fr-wasted-count">{stats.wasted.length} wasted {stats.wasted.length === 1 ? "step" : "steps"}</span>
          <span>{stats.wasted.length > 0 ? "Chosen on an old page" : "No action was chosen on an old page."}</span>
        </div>
        {stats.wasted.length > 0 && (
          <ul className="fr-wasted-list">
            {stats.wasted.map((item) => (
              <li key={item.eventIndex}>
                <span>Round {item.round}: </span>
                <span title={item.text}>{cleanActionText(item.text)}</span>
                <span className="fr-wasted-reason"> (chosen on the old page)</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="fr-compare-actions">
        <button type="button" className="fr-btn" onClick={onOpen}>
          Open in single view
        </button>
      </div>
    </article>
  );
}

function MetricRow({
  label,
  value,
  pct,
  sub,
}: {
  readonly label: string;
  readonly value: string;
  readonly pct?: string | undefined;
  readonly sub?: string | undefined;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>
        <span className="fr-num">{value}</span>
        {pct !== undefined && <span className="fr-cc-pct">{pct}</span>}
        {sub !== undefined && sub !== "" && <span className="fr-cc-subrow">{sub}</span>}
      </td>
    </tr>
  );
}
