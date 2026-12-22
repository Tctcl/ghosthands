import type {
  AudioSetupPlan,
  PhoneAudioRoute,
  PhoneMicState,
  PhoneSpeakerState,
} from "../../../shared/audio.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";

/**
 * Pure audio routing model: device ports, PC targets, links, validity rules and
 * local state transitions. Nothing here talks to main, adb or the DOM.
 */

export type PortDirection = "input" | "output";
export type AudioDeviceKind = "android" | "switch";
export type AudioPortKind = "phone-mic" | "phone-speaker" | "bluetooth-mic" | "bluetooth-out" | "switch-out";
export type DeviceTone = "ecto" | "lantern";
export type PcTargetKind = "virtual-mic" | "virtual-speaker" | "existing-output";
export type PcTargetDirection = "mic" | "speaker";
export type DeviceAudioStatus = "muted" | "live" | "linked" | "idle";

export interface DeviceAudioPort {
  readonly id: string;
  readonly deviceKey: string;
  readonly deviceName: string;
  readonly deviceKind: AudioDeviceKind;
  readonly kind: AudioPortKind;
  readonly direction: PortDirection;
  readonly label: string;
}

export interface AudioDeviceGroup {
  readonly key: string;
  readonly name: string;
  readonly kind: AudioDeviceKind;
  readonly serial?: string;
  readonly ip?: string;
  readonly icon: "phone" | "gamepad";
  readonly tone: DeviceTone;
  readonly ports: readonly DeviceAudioPort[];
}

export interface SwitchAudioDevice {
  readonly ip: string;
  readonly name?: string;
}

export interface PcTarget {
  readonly id: string;
  readonly name: string;
  readonly kind: PcTargetKind;
  readonly direction: PcTargetDirection;
  /** The Windows endpoint id or Linux sink name for an existing output. */
  readonly source?: string;
}

export interface AudioLink {
  readonly id: string;
  readonly portId: string;
  readonly targetId: string;
}

export interface RoutingState {
  /** Virtual targets created by the user. Existing outputs come from the setup plan. */
  readonly targets: readonly PcTarget[];
  readonly links: readonly AudioLink[];
  readonly mutedTargetIds: readonly string[];
  readonly mutedDeviceKeys: readonly string[];
}

export const EMPTY_ROUTING_STATE: RoutingState = {
  targets: [],
  links: [],
  mutedTargetIds: [],
  mutedDeviceKeys: [],
};

export interface PhoneAudioRuntime {
  readonly phoneMic: PhoneMicState;
  readonly phoneSpeaker: PhoneSpeakerState;
}

export interface DesiredAudioHelpers {
  readonly phoneMic?: { readonly serial: string; readonly portId: string };
  readonly phoneSpeaker?: { readonly serial: string; readonly portId: string };
}

export function androidDeviceKey(serial: string): string {
  return serial;
}

export function switchDeviceKey(ip: string): string {
  return `switch:${ip}`;
}

export function groupMatchesKey(group: AudioDeviceGroup, key: string): boolean {
  return group.key === key || group.serial === key || group.ip === key;
}

function makePort(
  deviceKey: string,
  deviceName: string,
  deviceKind: AudioDeviceKind,
  kind: AudioPortKind,
  direction: PortDirection,
  label: string,
): DeviceAudioPort {
  return {
    id: `${deviceKey}:${kind}`,
    deviceKey,
    deviceName,
    deviceKind,
    kind,
    direction,
    label,
  };
}

function hasBluetoothRoute(route: PhoneAudioRoute | undefined): boolean {
  return route !== undefined && (route.kind === "bluetooth" || route.bluetoothActive);
}

/** Builds the device groups shown in the left column from adb devices, routes and Switches. */
export function buildDeviceGroups(input: {
  readonly devices: readonly Device[];
  readonly routes: Readonly<Record<string, PhoneAudioRoute>>;
  readonly switches?: readonly SwitchAudioDevice[];
}): readonly AudioDeviceGroup[] {
  const groups: AudioDeviceGroup[] = [];
  for (const device of input.devices) {
    if (!isReady(device)) continue;
    const key = androidDeviceKey(device.serial);
    const name = displayName(device);
    const ports: DeviceAudioPort[] = [
      makePort(key, name, "android", "phone-mic", "input", "Phone mic"),
      makePort(key, name, "android", "phone-speaker", "output", "Phone speaker"),
    ];
    if (hasBluetoothRoute(input.routes[device.serial])) {
      ports.push(
        makePort(key, name, "android", "bluetooth-mic", "input", "Bluetooth headset mic"),
        makePort(key, name, "android", "bluetooth-out", "output", "Bluetooth headset"),
      );
    }
    groups.push({
      key,
      name,
      kind: "android",
      serial: device.serial,
      icon: "phone",
      tone: "ecto",
      ports,
    });
  }
  for (const console of input.switches ?? []) {
    const key = switchDeviceKey(console.ip);
    const name = console.name ?? "Nintendo Switch";
    groups.push({
      key,
      name,
      kind: "switch",
      ip: console.ip,
      icon: "gamepad",
      tone: "lantern",
      ports: [makePort(key, name, "switch", "switch-out", "output", "Switch audio out")],
    });
  }
  return groups;
}

export function filterDeviceGroups(groups: readonly AudioDeviceGroup[], key: string | undefined): readonly AudioDeviceGroup[] {
  if (key === undefined || key === "") return groups;
  return groups.filter((group) => groupMatchesKey(group, key));
}

/** Existing PC outputs to mirror, derived from the audio setup plan. Never the default devices themselves. */
export function existingOutputTargets(plan: AudioSetupPlan | undefined): readonly PcTarget[] {
  if (plan === undefined) return [];
  if (plan.platform === "win32") {
    return plan.endpoints
      .filter((endpoint) => endpoint.direction === "playback" && !endpoint.isCable)
      .map((endpoint) => ({
        id: `existing:${endpoint.id}`,
        name: endpoint.name,
        kind: "existing-output" as const,
        direction: "speaker" as const,
        source: endpoint.id,
      }));
  }
  if (plan.platform === "linux" && plan.linux !== undefined) {
    return plan.linux.sinks
      .filter((sink) => !sink.isMonitor && !/ghosthands/i.test(`${sink.name} ${sink.description ?? ""}`))
      .map((sink) => ({
        id: `existing:${sink.name}`,
        name: sink.description ?? sink.name,
        kind: "existing-output" as const,
        direction: "speaker" as const,
        source: sink.name,
      }));
  }
  return [];
}

export function isVirtualTarget(target: PcTarget): boolean {
  return target.kind === "virtual-mic" || target.kind === "virtual-speaker";
}

/** Virtual targets first (in creation order), then existing outputs from the plan. */
export function mergeTargets(
  virtualTargets: readonly PcTarget[],
  plan: AudioSetupPlan | undefined,
): readonly PcTarget[] {
  const result: PcTarget[] = [];
  const seen = new Set<string>();
  for (const target of virtualTargets) {
    if (!isVirtualTarget(target) || seen.has(target.id)) continue;
    seen.add(target.id);
    result.push(target);
  }
  for (const target of existingOutputTargets(plan)) {
    if (seen.has(target.id)) continue;
    seen.add(target.id);
    result.push(target);
  }
  return result;
}

export function targetDirectionForPort(port: DeviceAudioPort): PcTargetDirection {
  return port.direction === "input" ? "mic" : "speaker";
}

export function targetKindLabel(kind: PcTargetKind): string {
  switch (kind) {
    case "virtual-mic":
      return "Virtual mic";
    case "virtual-speaker":
      return "Virtual speaker";
    case "existing-output":
      return "Mirror output";
  }
}

export function portDirectionLabel(direction: PortDirection): "IN" | "OUT" {
  return direction === "input" ? "IN" : "OUT";
}

/**
 * Validity rules:
 * - An input port can link only to a virtual mic.
 * - An output port can link to a virtual speaker or mirror an existing PC output.
 * - A target can be linked to one port at a time. The current port's own link stays valid.
 */
export function canLinkPortToTarget(
  port: DeviceAudioPort,
  target: PcTarget,
  links: readonly AudioLink[],
): boolean {
  if (target.direction !== targetDirectionForPort(port)) return false;
  if (port.direction === "input") {
    if (target.kind !== "virtual-mic") return false;
  } else if (target.kind !== "virtual-speaker" && target.kind !== "existing-output") {
    return false;
  }
  return !links.some((link) => link.targetId === target.id && link.portId !== port.id);
}

export function validTargetsForPort(
  port: DeviceAudioPort,
  targets: readonly PcTarget[],
  links: readonly AudioLink[],
): readonly PcTarget[] {
  return targets.filter((target) => canLinkPortToTarget(port, target, links));
}

export function linkId(portId: string, targetId: string): string {
  return `${portId}->${targetId}`;
}

export function linkForPort(links: readonly AudioLink[], portId: string): AudioLink | undefined {
  return links.find((link) => link.portId === portId);
}

export function linkForTarget(links: readonly AudioLink[], targetId: string): AudioLink | undefined {
  return links.find((link) => link.targetId === targetId);
}

export function setPortLink(state: RoutingState, port: DeviceAudioPort, target: PcTarget | undefined): RoutingState {
  if (target === undefined) {
    if (!state.links.some((link) => link.portId === port.id)) return state;
    return { ...state, links: state.links.filter((link) => link.portId !== port.id) };
  }
  if (!canLinkPortToTarget(port, target, state.links)) return state;
  const existing = linkForPort(state.links, port.id);
  if (existing !== undefined && existing.targetId === target.id) return state;
  const links = state.links.filter((link) => link.portId !== port.id && link.targetId !== target.id);
  return {
    ...state,
    links: [...links, { id: linkId(port.id, target.id), portId: port.id, targetId: target.id }],
  };
}

export function removePortLink(state: RoutingState, portId: string): RoutingState {
  if (!state.links.some((link) => link.portId === portId)) return state;
  return { ...state, links: state.links.filter((link) => link.portId !== portId) };
}

function toggleId(list: readonly string[], id: string): readonly string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

export function toggleTargetMute(state: RoutingState, targetId: string): RoutingState {
  return { ...state, mutedTargetIds: toggleId(state.mutedTargetIds, targetId) };
}

export function toggleDeviceMute(state: RoutingState, deviceKey: string): RoutingState {
  return { ...state, mutedDeviceKeys: toggleId(state.mutedDeviceKeys, deviceKey) };
}

export function virtualTargetName(port: DeviceAudioPort): string {
  switch (port.kind) {
    case "phone-mic":
      return `${port.deviceName} mic`;
    case "bluetooth-mic":
      return `${port.deviceName} headset mic`;
    case "phone-speaker":
      return `${port.deviceName} speaker`;
    case "bluetooth-out":
      return `${port.deviceName} headset`;
    case "switch-out":
      return "Switch audio";
  }
}

function uniqueName(base: string, targets: readonly PcTarget[]): string {
  const names = new Set(targets.map((target) => target.name));
  if (!names.has(base)) return base;
  let suffix = 2;
  while (names.has(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
}

function slug(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned === "" ? "virtual" : cleaned;
}

function uniqueId(prefix: string, base: string, targets: readonly PcTarget[]): string {
  const ids = new Set(targets.map((target) => target.id));
  const root = `${prefix}:${slug(base)}`;
  if (!ids.has(root)) return root;
  let suffix = 2;
  while (ids.has(`${root}-${suffix}`)) suffix += 1;
  return `${root}-${suffix}`;
}

function makeVirtualTarget(port: DeviceAudioPort, targets: readonly PcTarget[]): PcTarget {
  const name = uniqueName(virtualTargetName(port), targets);
  const kind: PcTargetKind = port.direction === "input" ? "virtual-mic" : "virtual-speaker";
  return {
    id: uniqueId("virtual", name, targets),
    name,
    kind,
    direction: targetDirectionForPort(port),
  };
}

export function addVirtualTargetAndLink(
  state: RoutingState,
  port: DeviceAudioPort,
): { readonly state: RoutingState; readonly target: PcTarget } {
  const target = makeVirtualTarget(port, state.targets);
  const withTarget: RoutingState = { ...state, targets: [...state.targets, target] };
  return { state: setPortLink(withTarget, port, target), target };
}

export function addStandaloneVirtualTarget(
  state: RoutingState,
  kind: "virtual-mic" | "virtual-speaker",
): { readonly state: RoutingState; readonly target: PcTarget } {
  const base = kind === "virtual-mic" ? "Virtual mic" : "Virtual speaker";
  const name = uniqueName(base, state.targets);
  const target: PcTarget = {
    id: uniqueId("virtual", name, state.targets),
    name,
    kind,
    direction: kind === "virtual-mic" ? "mic" : "speaker",
  };
  return { state: { ...state, targets: [...state.targets, target] }, target };
}

export function linksForDevice(
  links: readonly AudioLink[],
  groups: readonly AudioDeviceGroup[],
  deviceKey: string,
): readonly AudioLink[] {
  const group = groups.find((candidate) => groupMatchesKey(candidate, deviceKey));
  if (group === undefined) return [];
  const portIds = new Set(group.ports.map((port) => port.id));
  return links.filter((link) => portIds.has(link.portId));
}

export function linkCountForDevice(
  links: readonly AudioLink[],
  groups: readonly AudioDeviceGroup[],
  deviceKey: string,
): number {
  return linksForDevice(links, groups, deviceKey).length;
}

export function deviceAudioStatus(
  deviceKey: string,
  groups: readonly AudioDeviceGroup[],
  state: RoutingState,
  runtime: PhoneAudioRuntime | undefined,
): DeviceAudioStatus {
  const group = groups.find((candidate) => groupMatchesKey(candidate, deviceKey));
  if (state.mutedDeviceKeys.includes(deviceKey) || (group !== undefined && state.mutedDeviceKeys.includes(group.key))) {
    return "muted";
  }
  if (runtime !== undefined) {
    const serial =
      group?.serial ?? (group === undefined && !deviceKey.startsWith("switch:") ? deviceKey : undefined);
    if (serial !== undefined) {
      if (runtime.phoneMic.running && runtime.phoneMic.serial === serial) return "live";
      if (runtime.phoneSpeaker.running && runtime.phoneSpeaker.serial === serial) return "live";
    }
  }
  const linked =
    group !== undefined
      ? state.links.some((link) => group.ports.some((port) => port.id === link.portId))
      : state.links.some((link) => link.portId.startsWith(`${deviceKey}:`));
  return linked ? "linked" : "idle";
}

/** Which single phone mic and phone speaker helper should run for the current links and mutes. */
export function desiredAudioHelpers(
  groups: readonly AudioDeviceGroup[],
  state: RoutingState,
): DesiredAudioHelpers {
  const portById = new Map<string, DeviceAudioPort>();
  const groupByKey = new Map<string, AudioDeviceGroup>();
  for (const group of groups) {
    groupByKey.set(group.key, group);
    for (const port of group.ports) portById.set(port.id, port);
  }
  let phoneMic: { readonly serial: string; readonly portId: string } | undefined;
  let phoneSpeaker: { readonly serial: string; readonly portId: string } | undefined;
  for (const link of state.links) {
    const port = portById.get(link.portId);
    if (port === undefined || port.deviceKind !== "android") continue;
    const group = groupByKey.get(port.deviceKey);
    if (group === undefined || group.serial === undefined) continue;
    if (state.mutedDeviceKeys.includes(port.deviceKey) || state.mutedDeviceKeys.includes(group.key)) continue;
    if (state.mutedTargetIds.includes(link.targetId)) continue;
    if (port.direction === "input" && phoneMic === undefined) {
      phoneMic = { serial: group.serial, portId: port.id };
    } else if (port.direction === "output" && phoneSpeaker === undefined) {
      phoneSpeaker = { serial: group.serial, portId: port.id };
    }
    if (phoneMic !== undefined && phoneSpeaker !== undefined) break;
  }
  return {
    ...(phoneMic === undefined ? {} : { phoneMic }),
    ...(phoneSpeaker === undefined ? {} : { phoneSpeaker }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim() !== "" && !result.includes(item)) result.push(item);
  }
  return result;
}

/** Tolerant parser for the saved routing state in localStorage. */
export function parseRoutingState(raw: unknown): RoutingState {
  if (!isRecord(raw)) return EMPTY_ROUTING_STATE;
  const targets: PcTarget[] = [];
  const targetIds = new Set<string>();
  const rawTargets = raw["targets"];
  if (Array.isArray(rawTargets)) {
    for (const item of rawTargets) {
      if (!isRecord(item)) continue;
      const id = stringField(item, "id");
      const name = stringField(item, "name");
      const kind = item["kind"];
      const direction = item["direction"];
      if (id === undefined || name === undefined) continue;
      if (kind !== "virtual-mic" && kind !== "virtual-speaker") continue;
      if (direction !== "mic" && direction !== "speaker") continue;
      if (kind === "virtual-mic" && direction !== "mic") continue;
      if (kind === "virtual-speaker" && direction !== "speaker") continue;
      if (targetIds.has(id)) continue;
      targetIds.add(id);
      targets.push({ id, name, kind, direction });
    }
  }
  const links: AudioLink[] = [];
  const linkIds = new Set<string>();
  const portIds = new Set<string>();
  const linkedTargets = new Set<string>();
  const rawLinks = raw["links"];
  if (Array.isArray(rawLinks)) {
    for (const item of rawLinks) {
      if (!isRecord(item)) continue;
      const portId = stringField(item, "portId");
      const targetId = stringField(item, "targetId");
      if (portId === undefined || targetId === undefined) continue;
      if (!targetIds.has(targetId) && !targetId.startsWith("existing:")) continue;
      if (portIds.has(portId) || linkedTargets.has(targetId)) continue;
      const id = stringField(item, "id") ?? linkId(portId, targetId);
      if (linkIds.has(id)) continue;
      linkIds.add(id);
      portIds.add(portId);
      linkedTargets.add(targetId);
      links.push({ id, portId, targetId });
    }
  }
  return {
    targets,
    links,
    mutedTargetIds: stringList(raw["mutedTargetIds"]),
    mutedDeviceKeys: stringList(raw["mutedDeviceKeys"]),
  };
}
