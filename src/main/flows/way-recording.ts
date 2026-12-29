import { randomBytes } from "node:crypto";
import { rememberedWayFlow } from "../../shared/flows/official.js";
import {
  MAX_COORDINATE,
  type DoneWhen,
  type FlowEvent,
  type Recording,
  type RecordingState,
} from "../../shared/flows/recording.js";
import { labelOf } from "../adapters/maps.js";
import { doneHolds, isPasswordNode, screenSignature } from "../adapters/ways.js";
import { isPasswordField, screenTexts } from "../picker/choices.js";
import type { UiNode } from "../ui-tree.js";
import { clampInt } from "./pieces/helpers.js";
import { FlowRecorder } from "./recorder.js";
import { collectSecrets, redactText } from "./redact.js";

export interface WayRecordingOptions {
  readonly goal: string;
  readonly package?: string | undefined;
  readonly doneWhen: DoneWhen;
  readonly values?: Readonly<Record<string, string>> | undefined;
  readonly deviceName: string;
  readonly size: { readonly width: number; readonly height: number };
  readonly now: () => number;
}

/** Shorter field contents would blank out half of the ordinary words on a screen. Fields are left out anyway. */
const MIN_FIELD_SECRET = 4;

const isField = (node: UiNode): boolean => /EditText|AutoComplete/.test(node.className);
const isSecretField = (node: UiNode): boolean => isPasswordField(node) || isPasswordNode(node);

const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

function inside(outer: UiNode["bounds"], inner: UiNode["bounds"]): boolean {
  return inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom;
}

/** The screen without text fields and what lies in them. */
export function withoutFields(nodes: readonly UiNode[]): UiNode[] {
  const fields = nodes.filter((node) => isField(node) || isSecretField(node));
  return nodes.filter((node) => !fields.some((field) => field === node || inside(field.bounds, node.bounds)));
}

/** What a tap is called in a recording. A text field is never named by what stands in it. */
export function tapText(nodes: readonly UiNode[], node: UiNode): string {
  if (isField(node) || isSecretField(node)) return "Tap a text field";
  const label = labelOf(withoutFields(nodes), node);
  return label === "" ? "Tap an element without a name" : `Tap ${label}`;
}

/** What stands in text fields, because the same words can also show up elsewhere on a page. */
export function fieldSecrets(nodes: readonly UiNode[]): string[] {
  const secrets: string[] = [];
  for (const node of nodes) {
    if (!isField(node) && !isSecretField(node)) continue;
    for (const text of [oneLine(node.text), oneLine(node.description)]) {
      if (text !== "" && (isSecretField(node) || text.length >= MIN_FIELD_SECRET)) secrets.push(text);
    }
  }
  return secrets;
}

/**
 * Records how a remembered way is repeated, for the flow viewer. It only listens: it reads nothing from the
 * phone itself, and nothing that goes wrong in here reaches the run.
 */
export class WayRecording {
  private readonly secrets = new Set<string>();
  private readonly events: FlowEvent[] = [];
  private readonly started: number;
  private round = 0;
  private steps = 0;
  private lastAt = 0;
  private lastNodes: readonly UiNode[] | undefined;
  private lastSignature: string | undefined;

  constructor(private readonly options: WayRecordingOptions) {
    this.started = options.now();
  }

  /** The screen as it is now, and whether the goal is met on it. The same read twice counts once. */
  saw(nodes: readonly UiNode[]): void {
    this.quietly(() => {
      if (nodes === this.lastNodes) return;
      const signature = screenSignature(nodes);
      const changed = signature !== this.lastSignature;
      this.lastNodes = nodes;
      this.lastSignature = signature;
      for (const secret of fieldSecrets(nodes)) this.secrets.add(secret);
      this.round += 1;
      this.add("read", "read_screen", "ok", {
        reads: 1,
        changed,
        texts: screenTexts(this.cleaned(nodes)),
      });
      const met = doneHolds(nodes, this.options.package, this.options.doneWhen);
      this.add("done", "check_done", met ? "yes" : "no", {
        done_when: { text: this.options.doneWhen.text, ...(this.options.doneWhen.checked === undefined ? {} : { checked: this.options.doneWhen.checked }) },
      });
    });
  }

  /** An action that is about to happen. Typed text is named by its key, never by what it says. */
  acts(kind: "tap" | "type" | "back" | "enter" | "scroll" | "launch", text: string, point?: { readonly x: number; readonly y: number }): void {
    this.quietly(() => {
      this.steps += 1;
      this.add("act", "act", "ok", {
        kind,
        text: redactText(oneLine(text), this.allSecrets()).slice(0, 500),
        ...(point === undefined
          ? {}
          : { x: clampInt(point.x, 0, MAX_COORDINATE), y: clampInt(point.y, 0, MAX_COORDINATE) }),
      });
    });
  }

  finish(state: RecordingState, message?: string): Recording | undefined {
    let recording: Recording | undefined;
    this.quietly(() => {
      if (state !== "done") {
        this.add("agent", "hand_back", state, message === undefined ? {} : { message: message.slice(0, 1000) });
      }
      const recorded = new Date(this.started).toISOString();
      const recorder = new FlowRecorder({
        flow: rememberedWayFlow,
        task: { goal: this.options.goal, done_when: this.options.doneWhen },
        device: { name: this.options.deviceName, width: this.options.size.width, height: this.options.size.height },
        id: `way-${recorded.slice(0, 19).replaceAll(/\D/g, "")}-${randomBytes(4).toString("hex")}`,
        recorded,
        values: this.options.values,
        secrets: this.allSecrets(),
      });
      for (const event of this.events) recorder.onEvent(event);
      recording = recorder.recording({
        state,
        steps: this.steps,
        tookMs: this.options.now() - this.started,
        ...(message === undefined ? {} : { message }),
      });
    });
    return recording;
  }

  /** Hides secrets before long lines are cut, because half of a secret would no longer be recognised. */
  private cleaned(nodes: readonly UiNode[]): UiNode[] {
    const secrets = this.allSecrets();
    return withoutFields(nodes).map((node) => ({
      ...node,
      text: redactText(oneLine(node.text), secrets),
      description: redactText(oneLine(node.description), secrets),
    }));
  }

  private allSecrets(): string[] {
    const values = collectSecrets(this.options.values);
    return collectSecrets(undefined, [...values, ...values.map(oneLine), ...this.secrets]);
  }

  private add(node: string, piece: FlowEvent["piece"], status: string, data: unknown): void {
    const at = Math.max(this.lastAt, Math.round(this.options.now() - this.started));
    // An event lasts until the next one, so waiting for a page shows up where the time went.
    const before = this.events.at(-1);
    if (before !== undefined) this.events[this.events.length - 1] = { ...before, took_ms: at - before.at_ms };
    this.lastAt = at;
    this.events.push({ round: Math.max(1, this.round), node, piece, at_ms: at, took_ms: 0, status, data } as FlowEvent);
  }

  private quietly(work: () => void): void {
    try {
      work();
    } catch {
      // A recording must never change or stop a run.
    }
  }
}
