import type { Flow } from "../../shared/flows/format.js";
import {
  flowEventSchema,
  MAX_DONE_TEXT_LENGTH,
  MAX_DURATION_MS,
  MAX_EVENTS,
  MAX_GOAL_LENGTH,
  MAX_DEVICE_NAME_LENGTH,
  MAX_RESULT_MESSAGE_LENGTH,
  MAX_RESULT_STEPS,
  RECORDING_FORMAT,
  type FlowEvent,
  type Recording,
  type RecordingDevice,
  type RecordingState,
  type RecordingTask,
} from "../../shared/flows/recording.js";
import { collectSecrets, redactText, redactValue } from "./redact.js";

export interface FlowRecorderOptions {
  readonly flow: Flow;
  readonly task: RecordingTask;
  readonly device: RecordingDevice;
  readonly id?: string | undefined;
  readonly recorded?: string | undefined;
  /** Values that were typed during the run, kept out of the recording. */
  readonly values?: Readonly<Record<string, string>> | undefined;
  /** Other secrets, such as what was in password fields, kept out of the recording. */
  readonly secrets?: readonly string[] | undefined;
}

export interface RecorderResult {
  readonly state: RecordingState;
  readonly steps: number | readonly string[];
  readonly tookMs?: number | undefined;
  readonly message?: string | undefined;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampText(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** Collects events from runFlow into a Recording, redacting secrets and counting dropped events. */
export class FlowRecorder {
  private readonly collected: FlowEvent[] = [];
  private dropped = 0;

  constructor(private readonly options: FlowRecorderOptions) {}

  readonly onEvent = (event: FlowEvent): void => {
    if (this.collected.length >= MAX_EVENTS) {
      this.dropped += 1;
      return;
    }
    const parsed = flowEventSchema.safeParse(event);
    if (!parsed.success) {
      this.dropped += 1;
      return;
    }
    this.collected.push(parsed.data);
  };

  get droppedEvents(): number {
    return this.dropped;
  }

  recording(result: RecorderResult): Recording {
    const secrets = collectSecrets(this.options.values, this.options.secrets);
    const goal = clampText(redactText(this.options.task.goal, secrets), MAX_GOAL_LENGTH);
    const task: RecordingTask = {
      goal,
      ...(this.options.task.done_when === undefined
        ? {}
        : {
            done_when: {
              ...this.options.task.done_when,
              text: clampText(redactText(this.options.task.done_when.text, secrets), MAX_DONE_TEXT_LENGTH),
            },
          }),
    };
    const device: RecordingDevice = {
      ...this.options.device,
      name: clampText(redactText(this.options.device.name, secrets), MAX_DEVICE_NAME_LENGTH),
    };
    const events: FlowEvent[] = [];
    for (const event of this.collected) {
      const data = redactValue(event.data, secrets);
      const parsed = flowEventSchema.safeParse({ ...event, data });
      if (parsed.success) events.push(parsed.data);
      else this.dropped += 1;
    }
    const steps = typeof result.steps === "number" ? result.steps : result.steps.length;
    const took = result.tookMs ?? 0;
    const message =
      result.message === undefined
        ? undefined
        : clampText(redactText(result.message, secrets), MAX_RESULT_MESSAGE_LENGTH);
    return {
      format: RECORDING_FORMAT,
      id: this.options.id ?? this.options.flow.id,
      flow: this.options.flow,
      task,
      device,
      recorded: this.options.recorded ?? new Date().toISOString(),
      result: {
        state: result.state,
        steps: clampInt(steps, 0, MAX_RESULT_STEPS),
        took_ms: clampInt(took, 0, MAX_DURATION_MS),
        ...(message === undefined ? {} : { message }),
      },
      events,
    };
  }
}
