import { describeGameMoves } from "./game-play.js";
import type {
  Macro,
  MacroDeviceKind,
  MacroFailedStep,
  MacroKey,
  MacroKeyModifiers,
  MacroRunResult,
  MacroStep,
  MacroTarget,
} from "./macros.js";

/** A request to pair with a phone over Wi-Fi and then connect to it. */
export interface WifiPairInput {
  readonly host: string;
  readonly pairingPort: number;
  readonly code: string;
  readonly connectPort: number;
}

/** A request to connect to an already paired phone over Wi-Fi. */
export interface WifiConnectInput {
  readonly host: string;
  readonly port: number;
}

export type RescueActionResult =
  | { readonly ok: true; readonly message: string; readonly serial?: string }
  | { readonly ok: false; readonly error: string };

/** What `fastboot getvar all` and `fastboot devices` tell us about a phone in the bootloader. */
export interface FastbootInfo {
  readonly serial: string;
  readonly product: string;
  readonly model: string;
  readonly bootloaderVersion?: string;
  readonly slot?: string;
  readonly slotCount?: string;
}

export type FastbootIdentifyResult =
  | { readonly ok: true; readonly info: FastbootInfo }
  | { readonly ok: false; readonly error: string };

export type FastbootRebootResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly error: string };

/** One installed Android system image in the SDK. */
export interface SystemImageInfo {
  /** API level from the folder name, such as 33 for android-33. */
  readonly apiLevel: number;
  /** Image tag, such as google_apis_playstore. */
  readonly tag: string;
  /** ABI such as x86_64 or arm64-v8a. */
  readonly abi: string;
}

export interface EmulatorInfo {
  readonly sdkRoot?: string;
  readonly sdkFound: boolean;
  readonly emulatorPath?: string;
  readonly avdmanagerPath?: string;
  readonly images: readonly SystemImageInfo[];
  /** API level suggested for the identified phone, or the default. */
  readonly recommendedApi: number;
  readonly recommendedImage?: SystemImageInfo;
  /** Exact sdkmanager command when the matching image is not installed. */
  readonly missingImageCommand?: string;
}

export interface EmulatorCreateInput {
  /** Codename from fastboot, such as cheetah. Omitted picks a generic Pixel. */
  readonly product?: string;
}

export type EmulatorCreateResult =
  | { readonly ok: true; readonly avdName: string; readonly message: string }
  | { readonly ok: false; readonly error: string; readonly sdkmanagerCommand?: string };

export interface SdcardFolderInfo {
  readonly name: string;
  readonly path: string;
  readonly label: string;
}

export type SdcardListResult =
  | { readonly ok: true; readonly folders: readonly SdcardFolderInfo[] }
  | { readonly ok: false; readonly error: string };

export type ChooseFolderResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };

export type PullFolderResult =
  | {
      readonly ok: true;
      readonly folder: string;
      readonly filesPulled: number;
      readonly filesSkipped: number;
      readonly bytes?: number;
      readonly message: string;
    }
  | { readonly ok: false; readonly folder: string; readonly error: string };

export type SpeechBackend = "sapi" | "espeak-ng" | "spd-say" | "none";

export interface SpeechInfo {
  readonly available: boolean;
  readonly backend: SpeechBackend;
  readonly reason?: string;
}

/** Progress of a copy off the phone, shown in the Rescue panel and returned by rescue_progress. */
export interface RescueCopyProgress {
  readonly active: boolean;
  readonly serial?: string;
  readonly folder?: string;
  readonly index: number;
  readonly total: number;
  readonly results: readonly PullFolderResult[];
}

/** The most recent recorded rehearsal run. */
export interface RescueRehearsalRecord {
  readonly macroName: string;
  readonly serial?: string;
  readonly completed: boolean;
  readonly stepsRun: number;
  readonly totalSteps: number;
  readonly failedStep?: MacroFailedStep;
  readonly at: string;
}

export interface RescueRehearsalProgress {
  readonly active: boolean;
  readonly last?: RescueRehearsalRecord;
}

export interface RescueEmulatorProgress {
  readonly active: boolean;
  readonly avdName?: string;
  readonly message?: string;
}

/** Progress queries for rescue actions. */
export interface RescueProgress {
  readonly copy: RescueCopyProgress;
  readonly rehearsal: RescueRehearsalProgress;
  readonly emulator: RescueEmulatorProgress;
}

/** A rehearsal run plus the fact that its outcome was recorded for rescue_progress. */
export interface RehearsalRunResult extends MacroRunResult {
  readonly recorded: true;
}

/** Printable rehearsal steps exported for a phone with a dead screen. */
export interface RehearsalExportResult {
  readonly id: string;
  readonly name: string;
  readonly markdown: string;
  readonly html: string;
}

const KEY_LABELS: Readonly<Record<MacroKey, string>> = {
  back: "Back",
  home: "Home",
  recents: "Recents",
  enter: "Enter",
  backspace: "Backspace",
  delete: "Delete",
  tab: "Tab",
  escape: "Escape",
  up: "Up arrow",
  down: "Down arrow",
  left: "Left arrow",
  right: "Right arrow",
  page_up: "Page up",
  page_down: "Page down",
  move_home: "Home",
  move_end: "End",
  search: "Search",
  menu: "Menu",
};

/** Readable key name with modifiers, such as "Alt+Right arrow". */
export function keyStepLabel(key: MacroKey, modifiers?: MacroKeyModifiers): string {
  const parts: string[] = [];
  if (modifiers?.ctrl === true) parts.push("Ctrl");
  if (modifiers?.alt === true) parts.push("Alt");
  if (modifiers?.shift === true) parts.push("Shift");
  parts.push(KEY_LABELS[key]);
  return parts.join("+");
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function targetWord(target: MacroTarget): string {
  return target.name ?? target.text ?? target.desc ?? target.resourceId ?? target.role ?? target.className ?? "element";
}

/** Plain-words instruction for one macro step, used in the panel and the printable rescue guide. */
export function macroStepInstruction(step: MacroStep, deviceKind: MacroDeviceKind = "phone"): string {
  const phone = deviceKind === "phone";
  const place = deviceKind === "desktop" ? "program" : "page";
  switch (step.kind) {
    case "key":
      return `Press ${keyStepLabel(step.key, step.modifiers)}.`;
    case "type":
      return `Type: ${step.text}`;
    case "voice":
      return `Say out loud: "${step.text}"`;
    case "checkpoint":
      return phone
        ? `Check: the phone shows or says "${step.text}".`
        : `Check: the ${place} shows "${step.text}".`;
    case "wait":
      return `Wait ${step.ms} ms.`;
    case "launch_app":
      return `Open the app ${step.package}.`;
    case "tap":
      if (step.target !== undefined) return `${phone ? "Tap" : "Click"} "${targetWord(step.target)}".`;
      if (phone) {
        return step.position === undefined
          ? "Tap the screen."
          : `Tap the screen at ${percent(step.position.x)} from the left and ${percent(step.position.y)} from the top.`;
      }
      return step.position === undefined
        ? `Click the ${place}.`
        : `Click the ${place} at ${percent(step.position.x)} from the left and ${percent(step.position.y)} from the top.`;
    case "swipe":
      return `Swipe from ${percent(step.from.x)}, ${percent(step.from.y)} to ${percent(step.to.x)}, ${percent(step.to.y)}.`;
    case "wait_for_element": {
      const target = targetWord(step.target);
      return `Wait for "${target}" to appear.`;
    }
    case "assert": {
      if (step.text !== undefined) {
        return phone
          ? `Check that the phone shows "${step.text}".`
          : `Check that the ${place} shows "${step.text}".`;
      }
      if (step.target !== undefined) {
        const target = targetWord(step.target);
        return phone ? `Check that "${target}" is on screen.` : `Check that "${target}" is on the ${place}.`;
      }
      return "Check the screen.";
    }
    case "game":
      return `Use the game controls: ${describeGameMoves(step.moves)}.`;
    case "fill":
      return `Write "${step.text}" into "${targetWord(step.target)}".`;
    case "select":
      return `Choose "${step.option}" in "${targetWord(step.target)}".`;
    case "press":
      return `Press ${step.key}.`;
    case "scroll":
      return `Scroll ${step.direction}.`;
    case "open":
      return `Open ${step.what}.`;
    case "helper":
      return `Use the helper: ${step.do}.`;
    case "goal":
      return `Reach: ${step.goal}.`;
    case "go_to":
      return `Go to ${step.place}.`;
    case "photo":
      return step.lens === undefined ? "Take a photo." : `Take a photo with the ${step.lens} lens.`;
    case "macro":
      return `Run the macro ${step.macro}.`;
  }
}

/** Every step in words, numbered, and with its device when there is more than one. */
export function numberedSteps(macro: Pick<Macro, "steps"> & Partial<Pick<Macro, "devices">>): string[] {
  const devices = macro.devices ?? [];
  return macro.steps.map((step, index) => {
    const slot = step.on === undefined ? devices[0] : devices.find(({ id }) => id === step.on);
    return `${index + 1}. ${devices.length > 1 && slot !== undefined ? `${slot.id}: ` : ""}${macroStepInstruction(step, slot?.kind)}`;
  });
}

/** Markdown instructions a user can print and follow on a phone with a dead screen. */
export function macroToMarkdown(macro: Pick<Macro, "name" | "steps">): string {
  return [
    `# ${macro.name}`,
    "",
    "Keyboard-only steps for a phone with a dead screen. Use an OTG keyboard on the phone and type the keys exactly.",
    "",
    ...numberedSteps(macro),
    "",
  ].join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Printable HTML instructions for a phone with a dead screen. */
export function macroToHtml(macro: Pick<Macro, "name" | "steps">): string {
  const items = numberedSteps(macro)
    .map((line) => `<li>${escapeHtml(line.replace(/^\d+\.\s*/, ""))}</li>`)
    .join("\n");
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtml(macro.name)}</title>`,
    "<style>body{font-family:system-ui,sans-serif;line-height:1.5;max-width:720px;margin:2rem auto;padding:0 1rem;color:#15171c;background:#fff}li{margin:0.4rem 0}@media print{body{margin:0}}</style>",
    "</head>",
    "<body>",
    `<h1>${escapeHtml(macro.name)}</h1>`,
    "<p>Keyboard-only steps for a phone with a dead screen. Use an OTG keyboard on the phone and type the keys exactly.</p>",
    `<ol>${items}</ol>`,
    "</body>",
    "</html>",
  ].join("\n");
}
