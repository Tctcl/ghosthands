import type { Action, Element } from "../drivers/contract.js";
import type { Size } from "../../shared/geometry.js";
import {
  macroPackageSchema,
  stepProblem,
  type MacroDeviceChoice,
  type MacroDeviceKind,
  type MacroDeviceSlot,
  type MacroDraft,
  type MacroKey,
  type MacroKeyModifiers,
  type MacroRecordingState,
  type MacroStep,
  type MacroTarget,
  type NormalizedPoint,
} from "../../shared/macros.js";
import { canonicalScope } from "../../shared/scope.js";

/** One device a remembered or recorded step happened on. */
export interface TrailDevice {
  readonly kind: MacroDeviceKind;
  /** Phone serial, browser id or app id. */
  readonly id: string;
  readonly display?: string | undefined;
  /** The website, program or app in front at the time. */
  readonly scope?: string | undefined;
  /** Where it was before the step: the full address of a page or the package of a phone app. */
  readonly place?: string | undefined;
}

export type TrailSource = "agent" | "user";

interface EventBase {
  readonly device: TrailDevice;
  readonly source: TrailSource;
  /** For an agent's step: the agent session that did it. */
  readonly agentId?: string | undefined;
}

/** One completed step, in the words the recorder needs. */
export type TrailEvent =
  | (EventBase & {
      readonly type: "tap";
      readonly target?: MacroTarget | undefined;
      readonly position?: NormalizedPoint | undefined;
      readonly how?: "double" | "right" | "long" | undefined;
    })
  | (EventBase & {
      readonly type: "swipe";
      readonly target?: MacroTarget | undefined;
      readonly from: NormalizedPoint;
      readonly to: NormalizedPoint;
      readonly durationMs: number;
    })
  | (EventBase & {
      readonly type: "fill";
      readonly target: MacroTarget;
      readonly text: string;
      readonly secret?: boolean | undefined;
      readonly known?: boolean | undefined;
      readonly field?: string | undefined;
    })
  | (EventBase & {
      readonly type: "type";
      readonly text: string;
      readonly secret?: boolean | undefined;
      readonly known?: boolean | undefined;
      readonly field?: string | undefined;
    })
  | (EventBase & { readonly type: "select"; readonly target: MacroTarget; readonly option: string })
  | (EventBase & { readonly type: "press"; readonly key: string })
  | (EventBase & { readonly type: "key"; readonly key: MacroKey; readonly modifiers?: MacroKeyModifiers | undefined })
  | (EventBase & {
      readonly type: "scroll";
      readonly direction: "up" | "down" | "left" | "right";
      readonly amount: number;
    })
  | (EventBase & { readonly type: "wait_for"; readonly text: string; readonly timeoutMs: number })
  | (EventBase & { readonly type: "open"; readonly address: string })
  | (EventBase & { readonly type: "launch_app"; readonly package: string });

export interface TrailHostAction {
  readonly kind: "browser" | "desktop";
  readonly device: string;
  readonly scope?: string | undefined;
  readonly place?: string | undefined;
  readonly source: TrailSource;
  readonly agentId?: string | undefined;
  readonly action: Action;
  readonly element?: Element | undefined;
}

export interface TrailUserText {
  readonly device: TrailDevice;
  readonly text: string;
  /** The field that has the focus, for a browser fill or a phone type. */
  readonly target?: MacroTarget | undefined;
  /** True only when Ghosthands knew at this moment which field had the focus. */
  readonly known: boolean;
  readonly secret?: boolean | undefined;
  readonly field?: string | undefined;
}

interface MemoryNote {
  readonly text: string;
  readonly source: TrailSource;
  readonly agentId?: string | undefined;
}

interface DeviceMemory {
  device: TrailDevice;
  readonly entries: {
    readonly step: MacroStep;
    readonly scope?: string | undefined;
    /** Gets to where this step was done, for when it comes first. */
    readonly opening?: MacroStep | undefined;
    readonly source: TrailSource;
    readonly agentId?: string | undefined;
  }[];
  readonly notes: MemoryNote[];
}

interface RecordingEntry {
  readonly device: TrailDevice;
  readonly slot: string;
  readonly step: MacroStep;
  readonly scope?: string | undefined;
}

interface PendingText {
  device: TrailDevice;
  text: string;
  target?: MacroTarget | undefined;
  known: boolean;
  secret: boolean;
  field?: string | undefined;
}

const MAX_REMEMBERED = 100;
const SCROLL_UNIT = 600;
const UNKNOWN_TYPING_NOTE = "Typing in an unknown field was left out. It is a blank now.";
const EMPTY_DRAFT: MacroDraft = { devices: [], steps: [], choices: [], notes: [] };

const UNSUPPORTED_NOTES: Readonly<Record<string, string>> = {
  upload: "The upload action was left out because a macro can't do it.",
  answer: "The dialog answer was left out because a macro can't do it.",
  back: "Going back was left out because a macro can't do it.",
  tab: "Switching tabs was left out because a macro can't do it.",
  close_tab: "Closing a tab was left out because a macro can't do it.",
  click_at: "A click by position was left out because a macro can't do it.",
  drag_at: "A drag was left out because a macro can't do it.",
};

const deviceKey = (device: Pick<TrailDevice, "kind" | "id">): string => `${device.kind}\u0000${device.id}`;

function scopeFor(kind: MacroDeviceKind, raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const direct = canonicalScope(raw.trim());
  if (direct !== undefined) return direct;
  if (kind === "browser") {
    let host = raw.trim().toLowerCase();
    if (host.includes("://")) {
      try {
        host = new URL(host).hostname;
      } catch {
        // Keep the text and try it as a name below.
      }
    }
    host = host.replace(/\/.*$/, "").replace(/:\d+$/, "");
    return canonicalScope(`web:${host}`);
  }
  if (kind === "desktop") {
    const base = raw.trim().split(/[\\/]/).at(-1) ?? raw.trim();
    return canonicalScope(`desktop:${base}`);
  }
  return canonicalScope(`android:${raw.trim()}`);
}

function targetOf(role: string | undefined, name: string | undefined): MacroTarget | undefined {
  const wantedRole = role?.trim().slice(0, 100);
  const wantedName = name?.trim().slice(0, 500);
  if ((wantedRole === undefined || wantedRole === "") && (wantedName === undefined || wantedName === "")) return undefined;
  return {
    ...(wantedRole === undefined || wantedRole === "" ? {} : { role: wantedRole }),
    ...(wantedName === undefined || wantedName === "" ? {} : { name: wantedName }),
  };
}

function blankName(field: string | undefined): string {
  const cleaned = (field ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 40);
  return cleaned === "" ? "text" : cleaned;
}

function nextPassword(steps: readonly MacroStep[]): string {
  let highest = 0;
  for (const step of steps) {
    const text = "text" in step && typeof step.text === "string" ? step.text : "";
    for (const match of text.matchAll(/\{\{password(\d*)\}\}/g)) {
      const suffix = match[1];
      const number = suffix === undefined || suffix === "" ? 1 : Number(suffix);
      if (Number.isFinite(number)) highest = Math.max(highest, number);
    }
  }
  return highest === 0 ? "password" : `password${highest + 1}`;
}

function cleanAddress(address: string): string {
  const withoutFragment = address.replace(/#.*$/s, "");
  return withoutFragment.replace(/\?.*$/s, "");
}

/** The address without parts that may sign someone in. */
function addressWithoutSecrets(address: string): string {
  if (!URL.canParse(address)) return cleanAddress(address);
  const url = new URL(address);
  const signsIn = (name: string): boolean => /pass(word|wd|code)|pwd|secret|token|session|sid$|^sig|signature|auth|^code$|otp|ticket|api[-_]?key|(^|[-_])key$/i.test(name);
  const fields = [...url.searchParams];
  if (fields.some(([name]) => signsIn(name))) url.search = new URLSearchParams(fields.filter(([name]) => !signsIn(name))).toString();
  if (/token|session|auth|code|key/i.test(url.hash)) url.hash = "";
  url.username = "";
  url.password = "";
  return url.href;
}

const HOME_SCREEN = /launcher|trebuchet|\.home$/i;
const NO_APP = /^com\.android\.systemui$|inputmethod|keyboard|permissioncontroller/i;

/** The step that gets to where a device is now. A macro starts with it, so it also works from somewhere else. */
function openingFor(device: TrailDevice, source: TrailSource): MacroStep | undefined {
  if (device.kind === "browser") {
    if (device.place === undefined || !/^https?:\/\//i.test(device.place)) return undefined;
    const what = source === "user" ? addressWithoutSecrets(device.place) : cleanAddress(device.place);
    return what.length > 2_000 ? undefined : { kind: "open", what };
  }
  if (device.kind !== "phone") return undefined;
  const app = device.place ?? device.scope;
  if (app === undefined || NO_APP.test(app)) return undefined;
  if (HOME_SCREEN.test(app)) return { kind: "press", key: "home" };
  return macroPackageSchema.safeParse(app).success ? { kind: "launch_app", package: app } : undefined;
}

/** True for a step that goes somewhere on its own. */
function isOpening(step: MacroStep): boolean {
  return step.kind === "open" || step.kind === "launch_app" || ((step.kind === "press" || step.kind === "key") && step.key === "home");
}

function scrollFromBy(by: { readonly x: number; readonly y: number }): { readonly direction: "up" | "down" | "left" | "right"; readonly amount: number } | undefined {
  const horizontal = Math.abs(by.x) > Math.abs(by.y);
  const distance = horizontal ? by.x : by.y;
  if (distance === 0) return undefined;
  const direction = horizontal ? (distance > 0 ? "right" : "left") : distance > 0 ? "down" : "up";
  const amount = Math.min(20, Math.max(0.1, Math.round((Math.abs(distance) / SCROLL_UNIT) * 10) / 10));
  return { direction, amount };
}

/** What the macro recorder and the last-steps memory remember. Memory only, never written to disk or the log. */
export class MacroTrail {
  private readonly last = new Map<string, DeviceMemory>();
  private readonly pending = new Map<string, PendingText>();
  /** What was typed lately, so a text to wait for doesn't give it away. */
  private readonly typed: string[] = [];
  private readonly listeners = new Set<(state: MacroRecordingState) => void>();
  private recording = false;
  private recordingEntries: RecordingEntry[] = [];
  private recordingSlots = new Map<string, { slot: string; device: TrailDevice }>();
  private recordingNotes: string[] = [];
  private draft: MacroDraft | undefined;

  /** Told on every change while recording, and when recording starts, stops or is discarded. */
  onChange(listener: (state: MacroRecordingState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  isRecording(): boolean {
    return this.recording;
  }

  recordingState(): MacroRecordingState {
    if (this.recording) return { recording: true, draft: this.buildRecordingDraft() };
    if (this.draft !== undefined) return { recording: false, draft: this.draft };
    return { recording: false };
  }

  startRecording(): void {
    this.flushText();
    this.recording = true;
    this.recordingEntries = [];
    this.recordingSlots = new Map();
    this.recordingNotes = [];
    this.draft = undefined;
    this.notify();
  }

  stopRecording(): MacroRecordingState {
    if (this.recording) {
      this.flushText();
      const draft = this.buildRecordingDraft();
      this.recording = false;
      this.draft = draft;
      this.notify();
    }
    return this.recordingState();
  }

  discardRecording(): void {
    const changed = this.recording || this.draft !== undefined;
    this.recording = false;
    this.recordingEntries = [];
    this.recordingSlots = new Map();
    this.recordingNotes = [];
    this.draft = undefined;
    if (changed) this.notify();
  }

  /** The last steps that worked on one device, oldest first, at most 100. With an agent id, only that agent's own steps. */
  lastMacroSteps(device: string, options: { readonly agentId?: string | undefined } = {}): MacroDraft {
    this.flushText();
    const memory = this.findMemory(device);
    if (memory === undefined) return EMPTY_DRAFT;
    const agentId = options.agentId;
    const entries = agentId === undefined ? memory.entries : memory.entries.filter((entry) => entry.source === "agent" && entry.agentId === agentId);
    const notes = agentId === undefined ? memory.notes.map((note) => note.text) : memory.notes.filter((note) => note.source === "agent" && note.agentId === agentId).map((note) => note.text);
    const kind = memory.device.kind;
    const slot: MacroDeviceSlot = { id: kind, kind, ...scopeSlot(entries) };
    const first = entries[0];
    const opening = first === undefined || isOpening(first.step) ? undefined : first.opening;
    const stepList = [...(opening === undefined ? [] : [opening]), ...entries.map(({ step }) => stripOn(step))];
    const choices: MacroDeviceChoice[] = [
      {
        slot: slot.id,
        device: memory.device.id,
        ...(memory.device.display === undefined ? {} : { display: memory.device.display }),
      },
    ];
    return {
      devices: [slot],
      steps: stepList,
      choices,
      notes,
    };
  }

  /** Forgets a device's remembered steps and pending typing, as when its browser closes and the number is used again. */
  forgetDevice(kind: MacroDeviceKind, id: string): void {
    const key = `${kind}\u0000${id}`;
    this.last.delete(key);
    this.pending.delete(key);
  }

  /** Remembers one action that the driver host finished with the outcome done. */
  recordHostAction(input: TrailHostAction): void {
    const device: TrailDevice = { kind: input.kind, id: input.device, ...(input.scope === undefined ? {} : { scope: input.scope }), ...(input.place === undefined ? {} : { place: input.place }) };
    const action = input.action;
    const element = input.element;
    const who = { source: input.source, ...(input.agentId === undefined ? {} : { agentId: input.agentId }) };
    const base = { device, source: input.source, ...(input.agentId === undefined ? {} : { agentId: input.agentId }) };
    switch (action.do) {
      case "click": {
        const target = targetOf(element?.role, element?.name);
        if (target?.name === undefined) {
          this.leaveOut(device, "A click on something without a name was left out.", who);
          return;
        }
        this.record({
          ...base,
          type: "tap",
          target,
          ...(action.how === undefined ? {} : { how: action.how }),
        });
        return;
      }
      case "fill": {
        const target = targetOf(element?.role, element?.name);
        if (target?.name === undefined) {
          this.leaveOut(device, "Typing into something without a name was left out.", who);
          return;
        }
        this.record({
          ...base,
          type: "fill",
          target,
          text: action.text,
          known: true,
          ...(element?.secret === true ? { secret: true } : {}),
          ...(element?.name === undefined ? {} : { field: element.name }),
        });
        return;
      }
      case "select": {
        const target = targetOf(element?.role, element?.name);
        if (target?.name === undefined) {
          this.leaveOut(device, "A choice in something without a name was left out.", who);
          return;
        }
        this.record({ ...base, type: "select", target, option: action.option });
        return;
      }
      case "press":
        if (input.source === "agent" && /^[a-zA-Z0-9]$/.test(action.key)) {
          this.leaveOut(device, "A single-letter key press was left out because it could spell a password.", who);
          return;
        }
        this.record({ ...base, type: "press", key: action.key });
        return;
      case "scroll": {
        const scroll = scrollFromBy(action.by);
        if (scroll !== undefined) this.record({ ...base, type: "scroll", ...scroll });
        return;
      }
      case "wait_for":
        this.record({ ...base, type: "wait_for", text: action.text, timeoutMs: action.timeoutMs });
        return;
      case "goto":
        this.record({ ...base, type: "open", address: action.address });
        return;
      default: {
        const note = UNSUPPORTED_NOTES[action.do];
        if (note !== undefined) this.leaveOut(device, note, who);
        return;
      }
    }
  }

  /** Remembers one completed step on a phone or another device. */
  record(event: TrailEvent): void {
    this.flushText();
    this.addEvent(event);
  }

  /** Starts or extends one run of user typing. Consecutive text becomes one fill or type step. */
  pushUserText(input: TrailUserText): void {
    if (input.text === "") return;
    const key = deviceKey(input.device);
    const current = this.pending.get(key);
    if (current !== undefined && !sameTarget(current, input)) {
      this.flushKey(key);
    }
    const existing = this.pending.get(key);
    if (existing === undefined) {
      this.pending.set(key, {
        device: input.device,
        text: input.text,
        ...(input.target === undefined ? {} : { target: input.target }),
        known: input.known,
        secret: input.secret === true,
        ...(input.field === undefined ? {} : { field: input.field }),
      });
      if (this.recording) this.notify();
      return;
    }
    existing.text += input.text;
    if (existing.target === undefined && input.target !== undefined) existing.target = input.target;
    existing.known = existing.known && input.known;
    if (input.secret === true) existing.secret = true;
    if (existing.field === undefined && input.field !== undefined) existing.field = input.field;
    existing.device = { ...existing.device, ...input.device };
    if (this.recording) this.notify();
  }

  /** True while some typed text waits to become one fill or type step. */
  hasPendingText(device: TrailDevice): boolean {
    return (this.pending.get(deviceKey(device))?.text.length ?? 0) > 0;
  }

  /** Backspace while typing in a panel. */
  removeUserTextChar(device: TrailDevice): void {
    const key = deviceKey(device);
    const current = this.pending.get(key);
    if (current === undefined) return;
    const letters = [...current.text];
    letters.pop();
    if (letters.length === 0) this.pending.delete(key);
    else current.text = letters.join("");
    if (this.recording) this.notify();
  }

  /** Turns pending typing into its fill or type step. */
  flushText(device?: TrailDevice): void {
    if (device === undefined) {
      for (const key of this.pending.keys()) this.flushKey(key);
      return;
    }
    this.flushKey(deviceKey(device));
  }

  /** A click or input that could not be remembered is left out, and the user is told why. */
  leaveOut(device: TrailDevice, note: string, who: { readonly source?: TrailSource; readonly agentId?: string | undefined } = {}): void {
    const memory = this.memory(device);
    addMemoryNote(memory.notes, note, who.source ?? "user", who.agentId);
    if (this.recording && addNote(this.recordingNotes, note)) this.notify();
  }

  private flushKey(key: string): void {
    const pending = this.pending.get(key);
    if (pending === undefined) return;
    this.pending.delete(key);
    if (pending.text === "") return;
    if (pending.device.kind === "phone") {
      this.addEvent({
        type: "type",
        device: pending.device,
        source: "user",
        text: pending.text,
        known: pending.known,
        ...(pending.secret ? { secret: true } : {}),
        ...(pending.field === undefined ? {} : { field: pending.field }),
      });
      return;
    }
    if (pending.target === undefined || pending.target.name === undefined) {
      this.leaveOut(pending.device, pending.known ? "Typing was left out because no field had the focus." : UNKNOWN_TYPING_NOTE, { source: "user" });
      return;
    }
    this.addEvent({
      type: "fill",
      device: pending.device,
      source: "user",
      target: pending.target,
      text: pending.text,
      known: pending.known,
      ...(pending.secret ? { secret: true } : {}),
      ...(pending.field === undefined ? {} : { field: pending.field }),
    });
  }

  private addEvent(event: TrailEvent): void {
    if ((event.type === "fill" || event.type === "type") && event.text.trim().length > 1) {
      this.typed.push(event.text.trim().toLowerCase());
      if (this.typed.length > MAX_REMEMBERED) this.typed.shift();
    }
    const lastMemory = this.memory(event.device);
    const builtForLast = this.build(event, false, lastMemory.entries.map(({ step }) => step));
    if (builtForLast.step !== undefined) {
      const scope = scopeFor(event.device.kind, event.device.scope);
      lastMemory.entries.push({
        step: builtForLast.step,
        ...(scope === undefined ? {} : { scope }),
        opening: openingFor(event.device, event.source),
        source: event.source,
        ...(event.agentId === undefined ? {} : { agentId: event.agentId }),
      });
      if (lastMemory.entries.length > MAX_REMEMBERED) lastMemory.entries.splice(0, lastMemory.entries.length - MAX_REMEMBERED);
      lastMemory.device = { ...lastMemory.device, ...event.device };
    }
    if (builtForLast.note !== undefined) addMemoryNote(lastMemory.notes, builtForLast.note, event.source, event.agentId);

    if (this.recording) {
      const slot = this.slotFor(event.device);
      const builtForDraft = this.build(event, true, this.recordingEntries.map(({ step }) => step));
      const draftScope = scopeFor(event.device.kind, event.device.scope);
      if (builtForDraft.step !== undefined) {
        pushOpening(this.recordingEntries, event.device, slot, builtForDraft.step);
        this.recordingEntries.push({
          device: event.device,
          slot,
          step: builtForDraft.step,
          ...(draftScope === undefined ? {} : { scope: draftScope }),
        });
      }
      if (builtForDraft.note !== undefined) addNote(this.recordingNotes, builtForDraft.note);
      if (builtForDraft.step !== undefined || builtForDraft.note !== undefined) this.notify();
    }
  }

  private build(
    event: TrailEvent,
    keepUserText: boolean,
    existing: readonly MacroStep[],
  ): { readonly step?: MacroStep; readonly note?: string } {
    const kind = event.device.kind;
    if (event.type === "fill" || event.type === "type") {
      const known = event.known !== false;
      const secret = event.secret === true;
      const text = !known || secret
        ? `{{${nextPassword(existing)}}}`
        : event.text === ""
          ? ""
          : event.source === "user" && keepUserText
            ? event.text
            : `{{${blankName(event.field)}}}`;
      const note = !known
        ? UNKNOWN_TYPING_NOTE
        : secret
          ? "Your password was left out. It is a blank now."
          : undefined;
      if (event.type === "type") {
        const step: MacroStep = { kind: "type", text };
        const valid = checked(step, kind);
        return valid === undefined ? {} : { step: valid, ...(note === undefined ? {} : { note }) };
      }
      const step: MacroStep = { kind: "fill", target: event.target, text };
      const valid = checked(step, kind);
      return valid === undefined ? {} : { step: valid, ...(note === undefined ? {} : { note }) };
    }
    let step: MacroStep;
    switch (event.type) {
      case "tap": {
        const target = event.target === undefined ? undefined : targetOf(event.target.role, event.target.name);
        if (kind !== "phone" && target?.name === undefined) {
          return { note: "A click on something without a name was left out." };
        }
        if (target?.name === undefined && event.position === undefined) {
          return { note: "A click on something without a name was left out." };
        }
        step = {
          kind: "tap",
          ...(target?.name === undefined ? {} : { target }),
          ...(event.position === undefined ? {} : { position: event.position }),
          ...(event.how === undefined ? {} : { how: event.how }),
        };
        break;
      }
      case "swipe":
        step = {
          kind: "swipe",
          ...(event.target === undefined ? {} : { target: event.target }),
          from: event.from,
          to: event.to,
          durationMs: event.durationMs,
        };
        break;
      case "select":
        step = { kind: "select", target: event.target, option: event.option };
        break;
      case "press":
        step = { kind: "press", key: event.key };
        break;
      case "key":
        step = { kind: "key", key: event.key, ...(event.modifiers === undefined ? {} : { modifiers: event.modifiers }) };
        break;
      case "scroll":
        step = { kind: "scroll", direction: event.direction, amount: event.amount };
        break;
      case "open": {
        const keep = event.source === "user" && keepUserText;
        step = { kind: "open", what: keep ? addressWithoutSecrets(event.address) : cleanAddress(event.address) };
        break;
      }
      case "wait_for": {
        const wanted = event.text.toLowerCase();
        if (this.typed.some((typed) => wanted.includes(typed))) {
          return { note: "Waiting for a text was left out because it holds something that was typed." };
        }
        step = { kind: "assert", text: event.text, timeoutMs: Math.max(1_000, event.timeoutMs) };
        break;
      }
      case "launch_app":
        step = { kind: "launch_app", package: event.package };
        break;
    }
    const valid = checked(step, kind);
    return valid === undefined ? {} : { step: valid };
  }

  private slotFor(device: TrailDevice): string {
    const key = deviceKey(device);
    const known = this.recordingSlots.get(key);
    if (known !== undefined) {
      known.device = { ...known.device, ...device };
      return known.slot;
    }
    const base = device.kind;
    const used = new Set([...this.recordingSlots.values()].map(({ slot }) => slot));
    let slot: string = base;
    for (let number = 2; used.has(slot); number += 1) slot = `${base}-${number}`;
    this.recordingSlots.set(key, { slot, device });
    return slot;
  }

  private buildRecordingDraft(): MacroDraft {
    const entries = [...this.recordingEntries];
    const notes = [...this.recordingNotes];
    for (const pending of this.pending.values()) {
      if (pending.text === "") continue;
      if (pending.device.kind !== "phone" && pending.target === undefined) continue;
      const slot = this.slotFor(pending.device);
      const event: TrailEvent =
        pending.device.kind === "phone"
          ? {
              type: "type",
              device: pending.device,
              source: "user",
              text: pending.text,
              known: pending.known,
              ...(pending.secret ? { secret: true } : {}),
              ...(pending.field === undefined ? {} : { field: pending.field }),
            }
          : {
              type: "fill",
              device: pending.device,
              source: "user",
              target: pending.target ?? { name: pending.field ?? "text" },
              text: pending.text,
              known: pending.known,
              ...(pending.secret ? { secret: true } : {}),
              ...(pending.field === undefined ? {} : { field: pending.field }),
            };
      const built = this.build(event, true, entries.map(({ step }) => step));
      if (built.step !== undefined) {
        const scope = scopeFor(pending.device.kind, pending.device.scope);
        pushOpening(entries, pending.device, slot, built.step);
        entries.push({ device: pending.device, slot, step: built.step, ...(scope === undefined ? {} : { scope }) });
      }
      if (built.note !== undefined) addNote(notes, built.note);
    }
    const slots: MacroDeviceSlot[] = [];
    const choices: MacroDeviceChoice[] = [];
    for (const { slot, device } of this.recordingSlots.values()) {
      const mine = entries.filter((entry) => entry.slot === slot);
      slots.push({ id: slot, kind: device.kind, ...scopeSlot(mine) });
      choices.push({
        slot,
        device: device.id,
        ...(device.display === undefined ? {} : { display: device.display }),
      });
    }
    const many = slots.length > 1;
    const steps = entries.map(({ slot, step }) => (many ? { ...step, on: slot } : step));
    return {
      devices: slots,
      steps,
      choices,
      notes,
    };
  }

  private memory(device: TrailDevice): DeviceMemory {
    const key = deviceKey(device);
    const known = this.last.get(key);
    if (known !== undefined) return known;
    const fresh: DeviceMemory = { device, entries: [], notes: [] };
    this.last.set(key, fresh);
    return fresh;
  }

  private findMemory(device: string): DeviceMemory | undefined {
    for (const memory of this.last.values()) {
      if (memory.device.id === device) return memory;
      if (deviceKey(memory.device) === device) return memory;
    }
    return undefined;
  }

  private notify(): void {
    const state = this.recordingState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // A listener that fails must not stop recording.
      }
    }
  }
}

/** Before the first step a user records on a device, the step that gets there. */
function pushOpening(entries: RecordingEntry[], device: TrailDevice, slot: string, step: MacroStep): void {
  if (isOpening(step) || entries.some((entry) => entry.slot === slot)) return;
  const opening = openingFor(device, "user");
  const scope = scopeFor(device.kind, device.scope);
  if (opening !== undefined) entries.push({ device, slot, step: opening, ...(scope === undefined ? {} : { scope }) });
}

function sameTarget(current: PendingText, next: TrailUserText): boolean {
  const before = current.target;
  const after = next.target;
  if (before === undefined || after === undefined) return before === after && current.known === next.known && current.secret === (next.secret === true);
  return (
    before.role === after.role &&
    before.name === after.name &&
    current.known === next.known &&
    current.secret === (next.secret === true) &&
    current.field === next.field
  );
}

function addNote(notes: string[], note: string): boolean {
  if (notes.includes(note)) return false;
  notes.push(note);
  if (notes.length > 20) notes.shift();
  return true;
}

function addMemoryNote(notes: MemoryNote[], text: string, source: TrailSource, agentId: string | undefined): boolean {
  if (notes.some((note) => note.text === text && note.source === source && note.agentId === agentId)) return false;
  notes.push({ text, source, ...(agentId === undefined ? {} : { agentId }) });
  if (notes.length > 20) notes.shift();
  return true;
}

function checked(step: MacroStep, kind: MacroDeviceKind): MacroStep | undefined {
  const problem = stepProblem(step, kind);
  return problem === undefined ? step : undefined;
}

function stripOn(step: MacroStep): MacroStep {
  if (!("on" in step) || step.on === undefined) return step;
  const { on: _on, ...rest } = step;
  return rest as MacroStep;
}

function scopeSlot(entries: readonly { readonly scope?: string | undefined }[]): { readonly scope?: string } {
  // A key or a scroll on a phone doesn't say which app it went to.
  const known = new Set(entries.flatMap(({ scope }) => (scope === undefined ? [] : [scope])));
  const [only] = known;
  return known.size === 1 && only !== undefined ? { scope: only } : {};
}

/** Converts a scroll of a driver, in pixels, to a macro's direction and amount in screens. */
export function scrollStepFromBy(by: { readonly x: number; readonly y: number }): { readonly direction: "up" | "down" | "left" | "right"; readonly amount: number } | undefined {
  return scrollFromBy(by);
}

/** Converts a point in a view to a screen fraction. */
export function normalizedFromPoint(point: { readonly x: number; readonly y: number }, size: Size): NormalizedPoint {
  return {
    x: size.width <= 0 ? 0 : Math.min(1, Math.max(0, point.x / size.width)),
    y: size.height <= 0 ? 0 : Math.min(1, Math.max(0, point.y / size.height)),
  };
}
