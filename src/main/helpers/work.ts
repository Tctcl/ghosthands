import type { AdapterMoveResult, AdapterReading } from "../../shared/adapters/state.js";
import type { HelperWork, HelperWorkerName } from "../../shared/helpers.js";
import { pictureTokens, textTokens } from "../../shared/tokens.js";
import type { Helper } from "./written-helper.js";

const KEPT_JOBS = 48;
/** The card shows work as it happens, but not more often than a person can see. */
const TELL_MS = 120;

interface Worker {
  runs: number;
  totalMs: number;
  lastMs: number;
  busy: number;
}

/** Measures what a helper's workers do, for the technical part of its card. Nothing here is made up. */
export class WorkLog {
  private readonly workers = new Map<HelperWorkerName, Worker>();
  private jobs: { readonly worker: HelperWorkerName; readonly ms: number }[] = [];
  private steps = 0;
  private stepMs = 0;
  private savedTokens = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly now: () => number,
    private readonly changed: () => void,
    private readonly memory: () => number | undefined = () => undefined,
  ) {}

  async measure<T>(name: HelperWorkerName, job: () => Promise<T>): Promise<T> {
    const worker = this.worker(name);
    const started = this.now();
    worker.busy++;
    this.tell();
    try {
      return await job();
    } finally {
      worker.busy--;
      this.done(name, this.now() - started);
    }
  }

  /** Notes a finished job that measured itself. */
  done(name: HelperWorkerName, ms: number): void {
    const worker = this.worker(name);
    worker.runs++;
    worker.totalMs += ms;
    worker.lastMs = ms;
    this.jobs = [...this.jobs, { worker: name, ms }].slice(-KEPT_JOBS);
    this.tell();
  }

  /** Counts what the agent got in one call, compared with one screenshot for each step in it. */
  answered(steps: number, ms: number, answer: unknown, size: { readonly width: number; readonly height: number } | undefined): void {
    this.steps += steps;
    this.stepMs += ms;
    if (size !== undefined) this.savedTokens += Math.max(0, steps * pictureTokens(size.width, size.height) - textTokens(JSON.stringify(answer).length));
    this.tell();
  }

  state(): HelperWork {
    const memoryMb = this.memory();
    return {
      workers: [...this.workers].map(([name, { runs, totalMs, lastMs, busy }]) => ({
        name,
        runs,
        busy: busy > 0,
        lastMs: Math.round(lastMs),
        averageMs: runs === 0 ? 0 : Math.round((totalMs / runs) * 10) / 10,
      })),
      jobs: this.jobs.map(({ worker, ms }) => ({ worker, ms: Math.round(ms) })),
      steps: this.steps,
      stepMs: this.steps === 0 ? 0 : Math.round(this.stepMs / this.steps),
      savedTokens: this.savedTokens,
      ...(memoryMb === undefined ? {} : { memoryMb }),
    };
  }

  close(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private worker(name: HelperWorkerName): Worker {
    let worker = this.workers.get(name);
    if (worker === undefined) this.workers.set(name, (worker = { runs: 0, totalMs: 0, lastMs: 0, busy: 0 }));
    return worker;
  }

  private tell(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.changed();
    }, TELL_MS);
    this.timer.unref();
  }
}

/** The same helper, with its answers and its taps counted. */
export function watched(helper: Helper, log: WorkLog, now: () => number, size: () => { readonly width: number; readonly height: number } | undefined): Helper {
  const count = async <T extends AdapterReading | { readonly state: AdapterReading; readonly moves?: readonly AdapterMoveResult[] }>(work: () => Promise<T>): Promise<T> => {
    const started = now();
    const answer = await work();
    log.answered("moves" in answer ? Math.max(1, answer.moves?.length ?? 1) : 1, now() - started, answer, size());
    return answer;
  };
  return {
    read: (check) => count(() => helper.read(check)),
    wait: (condition, timeoutMs, check) => count(() => helper.wait(condition, timeoutMs, check)),
    play: (moves, timeoutMs, hands) =>
      count(() =>
        helper.play(moves, timeoutMs, {
          check: () => hands.check(),
          exclusive: (work) => hands.exclusive(work),
          type: (text, label) => hands.type(text, label),
          goTo: (destination) => hands.goTo(destination),
          tap: (point, label) => log.measure("hands", () => hands.tap(point, label)),
          hold: (point, ms, label) => log.measure("hands", () => hands.hold(point, ms, label)),
          swipe: (from, to, ms, label) => log.measure("hands", () => hands.swipe(from, to, ms, label)),
          key: (key, label) => log.measure("hands", () => hands.key(key, label)),
        }),
      ),
  };
}
