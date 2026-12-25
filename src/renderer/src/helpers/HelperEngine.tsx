import { HELPER_WORKERS, type HelperWork } from "../../../shared/helpers.js";

function time(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms < 10 ? ms : Math.round(ms)} ms`;
}

/** The technical part of a helper's card: which workers ran, how often and how long. */
export function HelperEngine({ work }: { readonly work: HelperWork }) {
  const jobs = work.workers.reduce((sum, { runs }) => sum + runs, 0);
  const busy = work.workers.filter((worker) => worker.busy).length;
  // Short jobs stay visible next to long ones.
  const tallest = Math.max(1, ...work.jobs.map(({ ms }) => Math.sqrt(ms)));
  return (
    <section className="helper-engine" aria-label="Under the hood">
      <h4>
        Under the hood
        <span>
          {work.workers.length} {work.workers.length === 1 ? "worker" : "workers"}, {busy === 0 ? "none busy" : `${busy} busy`}
        </span>
      </h4>
      <dl className="engine-numbers">
        <div>
          <dt>Background jobs</dt>
          <dd>{jobs.toLocaleString("en-GB")}</dd>
        </div>
        <div>
          <dt>Per step</dt>
          <dd>{work.steps === 0 ? "None yet" : time(work.stepMs)}</dd>
        </div>
        <div title="Estimated, compared with one screenshot per step">
          <dt>Tokens saved</dt>
          <dd>{work.savedTokens < 1000 ? work.savedTokens : `${(work.savedTokens / 1000).toFixed(1)}k`}</dd>
        </div>
      </dl>
      <div className="engine-strip" role="img" aria-label={`The last ${work.jobs.length} background jobs by length`}>
        {work.jobs.map(({ worker, ms }, index) => (
          <span key={index} data-worker={worker} style={{ height: `${(100 * Math.sqrt(ms)) / tallest}%` }} />
        ))}
      </div>
      <ul className="engine-workers">
        {work.workers.map(({ name, runs, busy: isBusy, averageMs }) => (
          <li key={name} data-worker={name} data-busy={isBusy} title={HELPER_WORKERS[name].about}>
            <span className="engine-light" aria-hidden="true" />
            <span>{HELPER_WORKERS[name].label}</span>
            <span className="engine-count">
              {runs}× {time(averageMs)}
            </span>
          </li>
        ))}
      </ul>
      <p className="engine-note">
        All on this PC, without an AI model.{work.memoryMb === undefined ? "" : ` The locked room uses ${work.memoryMb} MB.`}
      </p>
    </section>
  );
}
