/**
 * Shared audio types and pure parsers for audio setup detection, phone audio
 * routes and the setup plan shown in the window and returned to agents.
 *
 * Nothing here runs a process or changes a device. The process code lives in
 * src/main/audio/.
 */

export const AUDIO_GUIDE_URL = "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/";

export type AudioPlatform = "win32" | "linux" | "unsupported";
export type AudioDirection = "playback" | "recording";
export type AudioDefaultRole =
  | "playback"
  | "recording"
  | "communicationsPlayback"
  | "communicationsRecording";

export interface AudioEndpoint {
  readonly id: string;
  readonly name: string;
  readonly direction: AudioDirection;
  readonly isCable: boolean;
  readonly isCableInput: boolean;
  readonly isCableOutput: boolean;
}

export interface AudioDefaults {
  readonly playback?: string;
  readonly recording?: string;
  readonly communicationsPlayback?: string;
  readonly communicationsRecording?: string;
}

export interface WindowsAudioSnapshot {
  readonly endpoints: readonly AudioEndpoint[];
  readonly defaults: AudioDefaults;
}

export interface LinuxAudioEndpoint {
  readonly name: string;
  readonly description?: string;
  readonly kind: "sink" | "source";
  readonly isDefault: boolean;
  readonly isMonitor: boolean;
  readonly isGhosthandsPhoneMic: boolean;
}

export interface LinuxAudioSnapshot {
  readonly sinks: readonly LinuxAudioEndpoint[];
  readonly sources: readonly LinuxAudioEndpoint[];
  readonly defaultSink?: string;
  readonly defaultSource?: string;
}

export interface AudioToolAvailability {
  readonly pactl: boolean;
  readonly pwDump: boolean;
  readonly pwCat: boolean;
  readonly pacat: boolean;
  readonly parec: boolean;
  readonly windowsAudioHelper: boolean;
  readonly phoneAudioDex: boolean;
}

export interface AudioSetupExists {
  readonly cableInput: boolean;
  readonly cableOutput: boolean;
  readonly cableInstalled: boolean;
  readonly phoneMicSource: boolean;
  readonly tools: AudioToolAvailability;
}

export interface AudioSetupReady {
  readonly phoneMic: boolean;
  readonly phoneSpeaker: boolean;
}

export interface AudioSetupPlan {
  readonly platform: AudioPlatform;
  readonly scanOk: boolean;
  readonly scanError?: string;
  readonly endpoints: readonly AudioEndpoint[];
  readonly linux?: LinuxAudioSnapshot;
  readonly defaults: AudioDefaults;
  readonly exists: AudioSetupExists;
  readonly cableInUseAsDefault: boolean;
  readonly cableDefaultRoles: readonly AudioDefaultRole[];
  readonly wouldAdd: readonly string[];
  readonly willNotTouch: readonly string[];
  readonly notes: readonly string[];
  readonly ready: AudioSetupReady;
  readonly guideUrl: string;
}

export interface AudioSetupOptions {
  readonly windowsAudioHelper: boolean;
  readonly phoneAudioDex: boolean;
  readonly tools: Omit<AudioToolAvailability, "windowsAudioHelper" | "phoneAudioDex">;
}

export interface AudioSetupInput {
  readonly platform: AudioPlatform;
  readonly scanOk: boolean;
  readonly scanError?: string;
  readonly windows?: WindowsAudioSnapshot;
  readonly linux?: LinuxAudioSnapshot;
  readonly options: AudioSetupOptions;
}

/** The phone's current audio output route, from dumpsys audio and bluetooth_manager. */
export type PhoneAudioRouteKind = "bluetooth" | "wired" | "usb" | "speaker" | "unknown";

export interface PhoneAudioRoute {
  readonly kind: PhoneAudioRouteKind;
  readonly playing: boolean;
  readonly bluetoothActive: boolean;
  readonly deviceName?: string;
  readonly address?: string;
  readonly label: string;
}

export interface PhoneMicState {
  readonly running: boolean;
  readonly serial?: string;
  readonly startedBy?: string;
  readonly sink: string;
}

export interface PhoneSpeakerState {
  readonly running: boolean;
  readonly serial?: string;
  readonly startedBy?: string;
  readonly route?: PhoneAudioRoute;
}

export interface AudioStatus {
  readonly plan: AudioSetupPlan;
  readonly phoneMic: PhoneMicState;
  readonly phoneSpeaker: PhoneSpeakerState;
  readonly route?: PhoneAudioRoute;
}

export interface AudioStateEvent {
  readonly phoneMic: PhoneMicState;
  readonly phoneSpeaker: PhoneSpeakerState;
}

export type PhoneMicActionResult =
  | { readonly ok: true; readonly phoneMic: PhoneMicState }
  | { readonly ok: false; readonly error: string };

export type PhoneSpeakerActionResult =
  | { readonly ok: true; readonly phoneSpeaker: PhoneSpeakerState }
  | { readonly ok: false; readonly error: string };

export function audioPlatformFor(platform: string): AudioPlatform {
  if (platform === "win32") return "win32";
  if (platform === "linux") return "linux";
  return "unsupported";
}

const CABLE_INPUT = /cable[\s_-]*input/i;
const CABLE_OUTPUT = /cable[\s_-]*output/i;

/** Classifies a friendly audio endpoint name into VB-Cable Input and Output. */
export function classifyAudioEndpointName(name: string): {
  readonly isCableInput: boolean;
  readonly isCableOutput: boolean;
  readonly isCable: boolean;
} {
  const isCableInput = CABLE_INPUT.test(name);
  const isCableOutput = CABLE_OUTPUT.test(name);
  return { isCableInput, isCableOutput, isCable: isCableInput || isCableOutput };
}

/**
 * Parses the fixed Windows audio probe output:
 *
 *   ENDPOINT<TAB>playback|recording<TAB>id<TAB>friendly name
 *   DEFAULT<TAB>playback|recording<TAB>console|communications<TAB>id<TAB>friendly name
 *
 * Malformed lines are ignored, so a partial probe still produces a usable snapshot.
 */
export function parseWindowsAudioOutput(output: string): WindowsAudioSnapshot {
  const raw: Array<{ id: string; name: string; direction: AudioDirection }> = [];
  const defaultLines: Array<{
    readonly direction: AudioDirection;
    readonly role: "console" | "communications";
    readonly id: string;
    readonly name: string;
  }> = [];

  for (const line of output.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    const kind = parts[0]?.trim();
    if (kind === "ENDPOINT") {
      const direction = parseDirection(parts[1]);
      const id = parts[2]?.trim() ?? "";
      const name = parts.slice(3).join("\t").trim();
      if (direction === undefined || id === "" || name === "") continue;
      raw.push({ id, name, direction });
    } else if (kind === "DEFAULT") {
      const direction = parseDirection(parts[1]);
      const role = parts[2]?.trim();
      const id = parts[3]?.trim() ?? "";
      const name = parts.slice(4).join("\t").trim();
      if (direction === undefined || id === "" || (role !== "console" && role !== "communications")) continue;
      defaultLines.push({ direction, role, id, name });
    }
  }

  const nameById = new Map<string, string>();
  const endpoints: AudioEndpoint[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const key = `${entry.direction}\n${entry.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cable = classifyAudioEndpointName(entry.name);
    nameById.set(`${entry.direction}\n${entry.id}`, entry.name);
    endpoints.push({
      id: entry.id,
      name: entry.name,
      direction: entry.direction,
      ...cable,
    });
  }

  const defaults: {
    playback?: string;
    recording?: string;
    communicationsPlayback?: string;
    communicationsRecording?: string;
  } = {};
  for (const entry of defaultLines) {
    const name = nameById.get(`${entry.direction}\n${entry.id}`) ?? entry.name;
    if (name === "") continue;
    if (entry.direction === "playback" && entry.role === "console") defaults.playback = name;
    else if (entry.direction === "playback" && entry.role === "communications") defaults.communicationsPlayback = name;
    else if (entry.direction === "recording" && entry.role === "console") defaults.recording = name;
    else defaults.communicationsRecording = name;
  }

  return { endpoints, defaults };
}

function parseDirection(value: string | undefined): AudioDirection | undefined {
  const trimmed = value?.trim();
  if (trimmed === "playback" || trimmed === "recording") return trimmed;
  if (trimmed === "render") return "playback";
  if (trimmed === "capture") return "recording";
  return undefined;
}

// ---- Linux: pactl and pw-dump ----

export interface PactlShortEntry {
  readonly name: string;
}

/** Parses `pactl list short sinks` or `pactl list short sources`. */
export function parsePactlShortList(output: string): readonly PactlShortEntry[] {
  const entries: PactlShortEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const tabbed = line.split("\t");
    let name: string | undefined;
    if (tabbed.length >= 2 && /^\d+$/.test(tabbed[0]?.trim() ?? "")) {
      name = tabbed[1]?.trim();
    } else {
      const fields = trimmed.split(/\s+/);
      if (fields.length >= 2 && /^\d+$/.test(fields[0] ?? "")) name = fields[1];
    }
    if (name === undefined || name === "") continue;
    entries.push({ name });
  }
  return entries;
}

/** Parses `pactl get-default-sink` or `pactl get-default-source`. */
export function parsePactlDefault(output: string): string | undefined {
  const line = output
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry !== "");
  return line === undefined || line === "" ? undefined : line;
}

export interface PwDumpNode {
  readonly name: string;
  readonly description?: string;
  readonly mediaClass: string;
}

/**
 * Parses `pw-dump` JSON for nodes that are audio sinks or sources. Returns an
 * empty list when the dump is not a JSON array; callers keep the pactl results.
 */
export function parsePwDump(output: string): readonly PwDumpNode[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const nodes: PwDumpNode[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    if (!("type" in item) || item.type !== "PipeWire:Interface:Node") continue;
    const info = "info" in item ? item.info : undefined;
    if (typeof info !== "object" || info === null) continue;
    const props = "props" in info ? info.props : undefined;
    if (typeof props !== "object" || props === null) continue;
    const name = readProp(props, "node.name");
    if (name === undefined) continue;
    const description = readProp(props, "node.description") ?? readProp(props, "node.nick");
    const mediaClass = readProp(props, "media.class") ?? "";
    if (seen.has(name)) continue;
    if (!/Audio\/(Sink|Source)/i.test(mediaClass)) continue;
    seen.add(name);
    nodes.push({
      name,
      mediaClass,
      ...(description === undefined ? {} : { description }),
    });
  }
  return nodes;
}

function readProp(props: object, key: string): string | undefined {
  const record: Record<string, unknown> = Object.fromEntries(Object.entries(props));
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

export interface LinuxAudioProbe {
  readonly sinks: string;
  readonly sources: string;
  readonly defaultSink?: string;
  readonly defaultSource?: string;
  readonly pwDump?: string;
}

/** Merges pactl short lists, defaults and optional pw-dump metadata into a clean snapshot. */
export function mergeLinuxAudioSnapshot(probe: LinuxAudioProbe): LinuxAudioSnapshot {
  const defaultSink = probe.defaultSink === undefined ? undefined : parsePactlDefault(probe.defaultSink);
  const defaultSource = probe.defaultSource === undefined ? undefined : parsePactlDefault(probe.defaultSource);
  const pwNodes = probe.pwDump === undefined ? [] : parsePwDump(probe.pwDump);
  const pwByName = new Map(pwNodes.map((node) => [node.name, node]));

  const sinks: LinuxAudioEndpoint[] = [];
  const seenSinks = new Set<string>();
  for (const entry of parsePactlShortList(probe.sinks)) {
    if (seenSinks.has(entry.name)) continue;
    seenSinks.add(entry.name);
    const pw = pwByName.get(entry.name);
    const description = pw?.description;
    sinks.push(linuxEndpoint(entry.name, description, "sink", entry.name === defaultSink));
  }
  for (const node of pwNodes) {
    if (!/Audio\/Sink/i.test(node.mediaClass) || seenSinks.has(node.name)) continue;
    seenSinks.add(node.name);
    sinks.push(linuxEndpoint(node.name, node.description, "sink", node.name === defaultSink));
  }

  const sources: LinuxAudioEndpoint[] = [];
  const seenSources = new Set<string>();
  for (const entry of parsePactlShortList(probe.sources)) {
    if (seenSources.has(entry.name)) continue;
    seenSources.add(entry.name);
    const pw = pwByName.get(entry.name);
    const description = pw?.description;
    sources.push(linuxEndpoint(entry.name, description, "source", entry.name === defaultSource));
  }
  for (const node of pwNodes) {
    if (!/Audio\/Source/i.test(node.mediaClass) || seenSources.has(node.name)) continue;
    seenSources.add(node.name);
    sources.push(linuxEndpoint(node.name, node.description, "source", node.name === defaultSource));
  }

  return {
    sinks,
    sources,
    ...(defaultSink === undefined ? {} : { defaultSink }),
    ...(defaultSource === undefined ? {} : { defaultSource }),
  };
}

function linuxEndpoint(
  name: string,
  description: string | undefined,
  kind: "sink" | "source",
  isDefault: boolean,
): LinuxAudioEndpoint {
  const combined = `${name} ${description ?? ""}`;
  return {
    name,
    kind,
    isDefault,
    ...(description === undefined ? {} : { description }),
    isMonitor: /\.monitor$/i.test(name) || /\bmonitor\b/i.test(description ?? ""),
    isGhosthandsPhoneMic:
      /ghosthands[_\s-]*phone[_\s-]*mic/i.test(combined) ||
      (kind === "source" && /ghosthands[_\s-]*mic/i.test(combined)),
  };
}

function isDefaultRoleCable(role: AudioDefaultRole, name: string | undefined): boolean {
  if (name === undefined) return false;
  const cable = classifyAudioEndpointName(name);
  if (role === "playback" || role === "communicationsPlayback") return cable.isCableInput || cable.isCable;
  return cable.isCableOutput || cable.isCable;
}

/** Builds the plan: what exists, what Ghosthands would add and what it never changes. */
export function buildAudioSetupPlan(input: AudioSetupInput): AudioSetupPlan {
  const platform = input.platform;
  const options = input.options;
  const tools: AudioToolAvailability = {
    ...options.tools,
    windowsAudioHelper: options.windowsAudioHelper,
    phoneAudioDex: options.phoneAudioDex,
  };

  if (platform === "win32") {
    const snapshot = input.windows ?? { endpoints: [], defaults: {} };
    const cableInput = snapshot.endpoints.some((endpoint) => endpoint.isCableInput);
    const cableOutput = snapshot.endpoints.some((endpoint) => endpoint.isCableOutput);
    const defaults = snapshot.defaults;
    const roles: AudioDefaultRole[] = [];
    if (isDefaultRoleCable("playback", defaults.playback)) roles.push("playback");
    if (isDefaultRoleCable("recording", defaults.recording)) roles.push("recording");
    if (isDefaultRoleCable("communicationsPlayback", defaults.communicationsPlayback)) {
      roles.push("communicationsPlayback");
    }
    if (isDefaultRoleCable("communicationsRecording", defaults.communicationsRecording)) {
      roles.push("communicationsRecording");
    }
    const cableInstalled = cableInput && cableOutput;
    const phoneMicReady = cableInput && cableOutput && tools.windowsAudioHelper;
    const phoneSpeakerReady = tools.windowsAudioHelper && tools.phoneAudioDex;
    const notes: string[] = [];
    if (!input.scanOk) {
      notes.push(
        input.scanError === undefined
          ? "Could not read the Windows sound devices. Try the check again."
          : `Could not read the Windows sound devices: ${input.scanError}`,
      );
    }
    if (!cableInput || !cableOutput) {
      notes.push(
        "VB-Cable was not found. Install VB-Cable from VB-Audio, then try again. Ghosthands never bundles or installs drivers.",
      );
    }
    if (roles.includes("playback")) {
      notes.push(
        "CABLE Input is already your default playback device. Ghosthands will not change it. To hear your PC, pick your speakers as the default, and pick CABLE Output as the microphone in apps that need the phone mic.",
      );
    }
    if (roles.includes("communicationsPlayback")) {
      notes.push(
        "CABLE Input is already your default communications playback device. Ghosthands will not change it. Pick your speakers as the default communications device if calls and notifications should stay on your headset or speakers.",
      );
    }
    if (roles.includes("recording")) {
      notes.push(
        "CABLE Output is already your default recording device. Ghosthands will not change it. Pick your usual microphone as the default recording device, and pick CABLE Output only in apps that need the phone mic.",
      );
    }
    if (roles.includes("communicationsRecording")) {
      notes.push(
        "CABLE Output is already your default communications recording device. Ghosthands will not change it. Pick your usual microphone as the default communications device if calls should use it.",
      );
    }
    if (!tools.windowsAudioHelper) {
      notes.push(
        "The Windows audio helper was not found. Build native/camera-helper with cargo build --release to enable phone audio routing.",
      );
    }
    if (!tools.phoneAudioDex) {
      notes.push("Phone speaker needs the helper built: run pnpm build:phone-audio");
    }
    const wouldAdd: string[] = [];
    if (cableInput && cableOutput) {
      wouldAdd.push("Phone mic: play the phone microphone into CABLE Input while Phone mic is on.");
    } else {
      wouldAdd.push("Phone mic: wait until VB-Cable is installed before routing the phone microphone.");
    }
    wouldAdd.push("Phone speaker: capture the PC default output and play it on the phone speaker over adb.");
    return {
      platform,
      scanOk: input.scanOk,
      ...(input.scanError === undefined ? {} : { scanError: input.scanError }),
      endpoints: snapshot.endpoints,
      defaults,
      exists: {
        cableInput,
        cableOutput,
        cableInstalled,
        phoneMicSource: cableInstalled,
        tools,
      },
      cableInUseAsDefault: roles.length > 0,
      cableDefaultRoles: roles,
      wouldAdd,
      willNotTouch: [
        "The Windows default playback and recording devices.",
        "The Windows default communications devices.",
        "Volume levels and mute settings.",
        "Other apps' audio and the phone's call audio settings.",
      ],
      notes,
      ready: { phoneMic: phoneMicReady, phoneSpeaker: phoneSpeakerReady },
      guideUrl: AUDIO_GUIDE_URL,
    };
  }

  if (platform === "linux") {
    const snapshot = input.linux ?? { sinks: [], sources: [] };
    const phoneMicSource = [...snapshot.sinks, ...snapshot.sources].some((endpoint) => endpoint.isGhosthandsPhoneMic);
    const phoneMicReady = tools.pactl && (tools.pwCat || tools.pacat);
    const phoneSpeakerReady = tools.parec && tools.phoneAudioDex;
    const notes: string[] = [];
    if (!input.scanOk) {
      notes.push(
        input.scanError === undefined
          ? "Could not read the PipeWire audio devices. Try the check again."
          : `Could not read the PipeWire audio devices: ${input.scanError}`,
      );
    }
    if (!tools.pactl) {
      notes.push("pactl was not found on PATH. Install PipeWire's pulseaudio-utils package, then try again.");
    }
    if (!tools.pwCat && !tools.pacat) {
      notes.push("pw-cat or pacat was not found on PATH. Install PipeWire's tools, then try again.");
    }
    if (!tools.parec) {
      notes.push("parec was not found on PATH. Install PipeWire's tools, then try again.");
    }
    if (!tools.phoneAudioDex) {
      notes.push("Phone speaker needs the helper built: run pnpm build:phone-audio");
    }
    if (phoneMicSource) {
      notes.push(
        "The Ghosthands phone mic source already exists. Ghosthands will reuse it and remove it when Phone mic stops.",
      );
    }
    return {
      platform,
      scanOk: input.scanOk,
      ...(input.scanError === undefined ? {} : { scanError: input.scanError }),
      endpoints: [],
      linux: snapshot,
      defaults: {
        ...(snapshot.defaultSink === undefined ? {} : { playback: snapshot.defaultSink }),
        ...(snapshot.defaultSource === undefined ? {} : { recording: snapshot.defaultSource }),
      },
      exists: {
        cableInput: false,
        cableOutput: false,
        cableInstalled: false,
        phoneMicSource,
        tools,
      },
      cableInUseAsDefault: false,
      cableDefaultRoles: [],
      wouldAdd: [
        "Phone mic: create a PipeWire null sink and remap source named \"Ghosthands phone mic\" while Phone mic is on, and remove them when it stops.",
        "Phone speaker: capture the default output's monitor with parec and play it on the phone speaker over adb.",
      ],
      willNotTouch: [
        "The default PipeWire or PulseAudio sink and source.",
        "Volume levels and mute settings.",
        "Other apps' audio and the phone's call audio settings.",
      ],
      notes,
      ready: { phoneMic: phoneMicReady, phoneSpeaker: phoneSpeakerReady },
      guideUrl: AUDIO_GUIDE_URL,
    };
  }

  return {
    platform,
    scanOk: input.scanOk,
    ...(input.scanError === undefined ? {} : { scanError: input.scanError }),
    endpoints: [],
    defaults: {},
    exists: {
      cableInput: false,
      cableOutput: false,
      cableInstalled: false,
      phoneMicSource: false,
      tools,
    },
    cableInUseAsDefault: false,
    cableDefaultRoles: [],
    wouldAdd: [],
    willNotTouch: ["This system's audio settings."],
    notes: ["Phone audio routing is available on Windows and Linux only."],
    ready: { phoneMic: false, phoneSpeaker: false },
    guideUrl: AUDIO_GUIDE_URL,
  };
}

// ---- Phone Bluetooth audio route ----

const ADDRESS = /(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/g;
const BLUETOOTH_AUDIO_LINE =
  /(?:TYPE_BLUETOOTH_(?:A2DP|SCO)|AUDIO_DEVICE_OUT_BLUETOOTH_(?:A2DP|SCO|HEAD|SCO)|BluetoothA2dp)/i;
const ACTIVE_HINT = /\b(?:active|current|connected|playing|selected|routing|device)\b/i;

/** Extracts remote Bluetooth device names and the active/connected address from bluetooth_manager. */
export function parseBluetoothManagerDevices(dump: string): {
  readonly names: ReadonlyMap<string, string>;
  readonly activeAddress?: string;
  readonly connected: boolean;
} {
  const names = new Map<string, string>();
  let activeAddress: string | undefined;
  let connected = false;
  const lines = dump.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const addresses = line.match(ADDRESS);
    if (addresses !== null && addresses.length > 0) {
      const address = addresses[0];
      if (address !== undefined) {
        const upper = address.toUpperCase();
        const after = line.slice(line.indexOf(address) + address.length);
        const cleaned = cleanName(after);
        if (cleaned !== undefined && !/^[0-9a-f:\s-]+$/i.test(cleaned)) {
          names.set(upper, cleaned);
        } else {
          const next = lines[index + 1] ?? "";
          const nextName = cleanName(next);
          if (nextName !== undefined && /^\s*(?:name|device name)\s*[:=]/i.test(next)) {
            names.set(upper, nextName);
          }
        }
        if (/mActiveDevice|Active device|activeDevice|Current device/i.test(line)) {
          activeAddress = upper;
        }
      }
    }
    const explicitName = /\b(?:name|deviceName|alias)\s*[:=]\s*"?([^"\r\n]+?)"?\s*$/i.exec(line);
    if (explicitName?.[1] !== undefined && addresses !== null && addresses.length > 0) {
      const upper = addresses[0]?.toUpperCase();
      const name = explicitName[1].trim();
      if (upper !== undefined && name !== "") names.set(upper, name);
    }
    if (/mActiveDevice|Active device|activeDevice|Current device/i.test(line)) {
      const match = line.match(ADDRESS);
      if (match?.[0] !== undefined) activeAddress = match[0].toUpperCase();
    }
    if (/(?:A2DP|a2dp|A2dp).{0,40}(?:connected|Connected|CONNECTED)|(?:connected|Connected).{0,40}(?:A2DP|a2dp|A2dp)|isA2dpPlaying\s*[:=]\s*true|mPlaying\s*[:=]\s*true|Connected devices/i.test(line)) {
      connected = true;
    }
  }
  if (activeAddress !== undefined) connected = true;
  if (names.size > 0 && /A2DP|A2dp|a2dp/i.test(dump)) {
    // A bonded or connected A2DP section is enough to know Bluetooth audio exists.
    if (activeAddress !== undefined) connected = true;
  }
  return {
    names,
    ...(activeAddress === undefined ? {} : { activeAddress }),
    connected,
  };
}

function cleanName(text: string): string | undefined {
  const trimmed = text
    .replace(/^[\s:;,\-–—|()[\]]+/, "")
    .replace(/[\s:;,\-–—|()[\]]+$/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Reports the phone's audio route from `dumpsys audio` and
 * `dumpsys bluetooth_manager`. Bluetooth audio wins when it is active.
 */
export function parsePhoneAudioRoute(audioDump: string, bluetoothDump: string): PhoneAudioRoute {
  const bluetooth = parseBluetoothManagerDevices(bluetoothDump);
  const audioLines = audioDump.split(/\r?\n/);
  let audioBluetooth = false;
  let audioAddress: string | undefined;
  let audioName: string | undefined;
  let wired = false;
  let usb = false;
  let speaker = false;

  for (const line of audioLines) {
    if (BLUETOOTH_AUDIO_LINE.test(line)) {
      const addresses = line.match(ADDRESS);
      if (addresses?.[0] !== undefined) audioAddress = addresses[0].toUpperCase();
      const name = extractNamedDevice(line);
      if (name !== undefined) audioName = name;
      if (ACTIVE_HINT.test(line) || /device\s*:/i.test(line) || /mDevice\s*[:=]/i.test(line)) {
        audioBluetooth = true;
      }
    }
    if (/TYPE_WIRED_(?:HEADSET|HEADPHONES)|AUDIO_DEVICE_OUT_WIRED_(?:HEADSET|HEADPHONES)|WiredHeadset/i.test(line)) {
      wired = true;
    }
    if (/TYPE_USB_(?:HEADSET|DEVICE)|AUDIO_DEVICE_OUT_USB_(?:HEADSET|DEVICE)|UsbHeadset/i.test(line)) {
      usb = true;
    }
    if (/TYPE_BUILTIN_SPEAKER|AUDIO_DEVICE_OUT_SPEAKER|Speaker/i.test(line)) {
      speaker = true;
    }
  }

  const bluetoothKind =
    audioBluetooth ||
    (bluetooth.activeAddress !== undefined && bluetooth.connected) ||
    (bluetooth.connected && bluetooth.names.size > 0 && /A2DP/i.test(bluetoothDump)) ||
    (audioLines.some((line) => BLUETOOTH_AUDIO_LINE.test(line)) && bluetooth.connected);

  const address = audioAddress ?? bluetooth.activeAddress;
  const name =
    audioName ??
    (address === undefined ? undefined : bluetooth.names.get(address)) ??
    firstMapValue(bluetooth.names);

  if (bluetoothKind) {
    const label =
      name === undefined || name === ""
        ? "Playing on Bluetooth audio"
        : `Playing on ${name}`;
    return {
      kind: "bluetooth",
      playing: true,
      bluetoothActive: true,
      ...(name === undefined || name === "" ? {} : { deviceName: name }),
      ...(address === undefined ? {} : { address }),
      label,
    };
  }
  if (usb) {
    return { kind: "usb", playing: true, bluetoothActive: false, label: "Playing on USB audio" };
  }
  if (wired) {
    return { kind: "wired", playing: true, bluetoothActive: false, label: "Playing on wired headphones" };
  }
  if (speaker) {
    return { kind: "speaker", playing: true, bluetoothActive: false, label: "Playing on the phone speaker" };
  }
  return { kind: "unknown", playing: false, bluetoothActive: false, label: "Audio route unknown" };
}

function extractNamedDevice(line: string): string | undefined {
  const match = /\b(?:device|name|alias)\s*[:=]\s*"?([^",\r\n]+?)"?\s*(?:,|$)/i.exec(line);
  if (match?.[1] === undefined) return undefined;
  const value = match[1].replace(ADDRESS, "").trim();
  if (value === "" || /^(?:TYPE_|AUDIO_DEVICE_|OUT_|IN_)/i.test(value)) return undefined;
  if (/^[A-Z0-9_]+$/.test(value)) return undefined;
  return value;
}

function firstMapValue(map: ReadonlyMap<string, string>): string | undefined {
  for (const value of map.values()) return value;
  return undefined;
}
