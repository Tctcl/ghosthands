import { describe, expect, it } from "vitest";
import {
  buildAudioSetupPlan,
  type AudioEndpoint,
  type AudioSetupPlan,
  type LinuxAudioEndpoint,
  type PhoneAudioRoute,
  type PhoneMicState,
  type PhoneSpeakerState,
} from "../../../shared/audio.js";
import type { Device } from "../../../shared/devices.js";
import {
  EMPTY_ROUTING_STATE,
  addStandaloneVirtualTarget,
  addVirtualTargetAndLink,
  buildDeviceGroups,
  canLinkPortToTarget,
  desiredAudioHelpers,
  deviceAudioStatus,
  existingOutputTargets,
  filterDeviceGroups,
  linkCountForDevice,
  mergeTargets,
  parseRoutingState,
  removePortLink,
  setPortLink,
  switchDeviceKey,
  targetKindLabel,
  toggleDeviceMute,
  toggleTargetMute,
  validTargetsForPort,
  virtualTargetName,
  type AudioDeviceGroup,
  type AudioPortKind,
  type DeviceAudioPort,
  type PcTarget,
} from "./routing.js";

const READY_PHONE: Device = { serial: "emulator-5554", state: "device", model: "Pixel_7_Pro" };
const SECOND_PHONE: Device = { serial: "192.168.1.20:5555", state: "device", model: "Galaxy_S24" };
const UNAUTHORIZED: Device = { serial: "ABC123", state: "unauthorized", model: "Pixel_9" };

const SPEAKER_ROUTE: PhoneAudioRoute = {
  kind: "speaker",
  playing: true,
  bluetoothActive: false,
  label: "Playing on the phone speaker",
};
const BLUETOOTH_ROUTE: PhoneAudioRoute = {
  kind: "bluetooth",
  playing: true,
  bluetoothActive: true,
  deviceName: "Pixel Buds",
  address: "AA:BB:CC:DD:EE:FF",
  label: "Playing on Pixel Buds",
};

const IDLE_MIC: PhoneMicState = { running: false, sink: "CABLE Input" };
const IDLE_SPEAKER: PhoneSpeakerState = { running: false };
const RUNNING_MIC: PhoneMicState = { running: true, serial: "emulator-5554", sink: "CABLE Input" };
const RUNNING_SPEAKER: PhoneSpeakerState = { running: true, serial: "emulator-5554" };

const OPTIONS = {
  windowsAudioHelper: true,
  phoneAudioDex: true,
  tools: { pactl: true, pwDump: true, pwCat: true, pacat: true, parec: true },
} as const;

function endpoint(id: string, name: string, direction: "playback" | "recording"): AudioEndpoint {
  return { id, name, direction, isCable: false, isCableInput: false, isCableOutput: false };
}

function cableEndpoint(id: string, name: string, direction: "playback" | "recording"): AudioEndpoint {
  return {
    id,
    name,
    direction,
    isCable: true,
    isCableInput: name.toLowerCase().includes("input"),
    isCableOutput: name.toLowerCase().includes("output"),
  };
}

function windowsPlan(endpoints: readonly AudioEndpoint[]): AudioSetupPlan {
  return buildAudioSetupPlan({
    platform: "win32",
    scanOk: true,
    windows: { endpoints, defaults: {} },
    options: OPTIONS,
  });
}

function linuxSink(name: string, description: string, extra?: Partial<LinuxAudioEndpoint>): LinuxAudioEndpoint {
  return { name, description, kind: "sink", isDefault: false, isMonitor: false, isGhosthandsPhoneMic: false, ...extra };
}

function linuxPlan(sinks: readonly LinuxAudioEndpoint[]): AudioSetupPlan {
  return buildAudioSetupPlan({
    platform: "linux",
    scanOk: true,
    linux: { sinks, sources: [] },
    options: OPTIONS,
  });
}

function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error("Expected at least one item");
  return item;
}

function findPort(groups: readonly AudioDeviceGroup[], kind: AudioPortKind): DeviceAudioPort {
  for (const group of groups) {
    for (const port of group.ports) {
      if (port.kind === kind) return port;
    }
  }
  throw new Error(`Missing port ${kind}`);
}

function groupsWithPhones(routes: Readonly<Record<string, PhoneAudioRoute>> = {}): readonly AudioDeviceGroup[] {
  return buildDeviceGroups({ devices: [READY_PHONE, UNAUTHORIZED], routes });
}

describe("buildDeviceGroups", () => {
  it("builds phone mic and phone speaker ports for ready Android devices only", () => {
    const groups = groupsWithPhones();
    expect(groups).toHaveLength(1);
    const group = first(groups);
    expect(group.key).toBe("emulator-5554");
    expect(group.name).toBe("Pixel 7 Pro");
    expect(group.icon).toBe("phone");
    expect(group.tone).toBe("ecto");
    expect(group.ports.map((port) => [port.kind, port.direction, port.label])).toEqual([
      ["phone-mic", "input", "Phone mic"],
      ["phone-speaker", "output", "Phone speaker"],
    ]);
  });

  it("adds Bluetooth headset mic and output ports only when the detected route is Bluetooth", () => {
    const bluetooth = groupsWithPhones({ "emulator-5554": BLUETOOTH_ROUTE });
    expect(bluetooth.map((group) => group.ports.map((port) => port.kind))).toEqual([
      ["phone-mic", "phone-speaker", "bluetooth-mic", "bluetooth-out"],
    ]);
    const speaker = groupsWithPhones({ "emulator-5554": SPEAKER_ROUTE });
    expect(speaker.map((group) => group.ports.map((port) => port.kind))).toEqual([["phone-mic", "phone-speaker"]]);
  });

  it("adds a Switch group with one output port", () => {
    const groups = buildDeviceGroups({
      devices: [READY_PHONE],
      routes: {},
      switches: [{ ip: "192.168.1.50" }, { ip: "192.168.1.51", name: "Living room Switch" }],
    });
    expect(groups.map((group) => group.key)).toEqual(["emulator-5554", "switch:192.168.1.50", "switch:192.168.1.51"]);
    const nintendo = groups[1];
    if (nintendo === undefined) throw new Error("Missing Switch group");
    expect(nintendo.name).toBe("Nintendo Switch");
    expect(nintendo.icon).toBe("gamepad");
    expect(nintendo.tone).toBe("lantern");
    expect(nintendo.ip).toBe("192.168.1.50");
    expect(nintendo.ports.map((port) => [port.kind, port.direction, port.label])).toEqual([
      ["switch-out", "output", "Switch audio out"],
    ]);
    expect(groups[2]?.name).toBe("Living room Switch");
  });
});

describe("existingOutputTargets", () => {
  it("lists Windows playback endpoints except VB-Cable", () => {
    const plan = windowsPlan([
      endpoint("speakers-id", "Speakers", "playback"),
      endpoint("headphones-id", "Headphones", "playback"),
      cableEndpoint("cable-in", "CABLE Input", "playback"),
      cableEndpoint("cable-out", "CABLE Output", "recording"),
      endpoint("mic-id", "USB Microphone", "recording"),
    ]);
    const targets = existingOutputTargets(plan);
    expect(targets.map((target) => [target.name, target.kind, target.direction, target.source])).toEqual([
      ["Speakers", "existing-output", "speaker", "speakers-id"],
      ["Headphones", "existing-output", "speaker", "headphones-id"],
    ]);
  });

  it("lists Linux sinks except monitors and Ghosthands sinks", () => {
    const plan = linuxPlan([
      linuxSink("alsa_output.speakers", "Speakers"),
      linuxSink("alsa_output.monitor", "Monitor of Speakers", { isMonitor: true }),
      linuxSink("ghosthands_phone_mic", "Ghosthands phone mic"),
    ]);
    expect(existingOutputTargets(plan).map((target) => [target.name, target.id, target.source])).toEqual([
      ["Speakers", "existing:alsa_output.speakers", "alsa_output.speakers"],
    ]);
  });

  it("returns nothing without a supported plan", () => {
    expect(existingOutputTargets(undefined)).toEqual([]);
    expect(existingOutputTargets(buildAudioSetupPlan({ platform: "unsupported", scanOk: true, options: OPTIONS }))).toEqual([]);
  });
});

describe("target validity", () => {
  const groups = groupsWithPhones();
  const input = findPort(groups, "phone-mic");
  const output = findPort(groups, "phone-speaker");
  const virtualMic: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };
  const virtualSpeaker: PcTarget = {
    id: "virtual:speaker",
    name: "Pixel 7 Pro speaker",
    kind: "virtual-speaker",
    direction: "speaker",
  };
  const existing: PcTarget = {
    id: "existing:speakers",
    name: "Speakers",
    kind: "existing-output",
    direction: "speaker",
    source: "speakers-id",
  };
  const targets = [virtualMic, virtualSpeaker, existing];

  it("offers only virtual mics to an input port", () => {
    expect(validTargetsForPort(input, targets, []).map((target) => target.id)).toEqual(["virtual:mic"]);
    expect(canLinkPortToTarget(input, virtualSpeaker, [])).toBe(false);
    expect(canLinkPortToTarget(input, existing, [])).toBe(false);
  });

  it("offers virtual speakers and existing outputs to an output port", () => {
    expect(validTargetsForPort(output, targets, []).map((target) => target.id)).toEqual([
      "virtual:speaker",
      "existing:speakers",
    ]);
    expect(canLinkPortToTarget(output, virtualMic, [])).toBe(false);
  });

  it("rejects a target linked to another port but keeps it for its own port", () => {
    const links = [{ id: "other->mic", portId: "other:phone-mic", targetId: "virtual:mic" }];
    expect(canLinkPortToTarget(input, virtualMic, links)).toBe(false);
    const ownLinks = [{ id: `${input.id}->virtual:mic`, portId: input.id, targetId: "virtual:mic" }];
    expect(canLinkPortToTarget(input, virtualMic, ownLinks)).toBe(true);
    expect(validTargetsForPort(input, targets, ownLinks).map((target) => target.id)).toEqual(["virtual:mic"]);
  });

  it("labels target kinds", () => {
    expect(targetKindLabel("virtual-mic")).toBe("Virtual mic");
    expect(targetKindLabel("virtual-speaker")).toBe("Virtual speaker");
    expect(targetKindLabel("existing-output")).toBe("Mirror output");
  });
});

describe("links", () => {
  const groups = groupsWithPhones();
  const input = findPort(groups, "phone-mic");
  const output = findPort(groups, "phone-speaker");
  const virtualMic: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };
  const virtualSpeaker: PcTarget = {
    id: "virtual:speaker",
    name: "Pixel 7 Pro speaker",
    kind: "virtual-speaker",
    direction: "speaker",
  };

  it("links, replaces and removes a port's target", () => {
    const linked = setPortLink(EMPTY_ROUTING_STATE, input, virtualMic);
    expect(linked.links).toHaveLength(1);
    expect(first(linked.links).portId).toBe(input.id);
    expect(first(linked.links).targetId).toBe("virtual:mic");
    expect(setPortLink(linked, input, virtualMic)).toBe(linked);
    const unlinked = removePortLink(linked, input.id);
    expect(unlinked.links).toEqual([]);
    expect(setPortLink(unlinked, output, virtualSpeaker).links[0]?.targetId).toBe("virtual:speaker");
  });

  it("refuses invalid links and targets already used by another port", () => {
    const linked = setPortLink(EMPTY_ROUTING_STATE, input, virtualMic);
    expect(setPortLink(EMPTY_ROUTING_STATE, input, virtualSpeaker)).toBe(EMPTY_ROUTING_STATE);
    const groupsWithTwo = buildDeviceGroups({
      devices: [READY_PHONE, SECOND_PHONE],
      routes: {},
    });
    const otherInput = findPort(groupsWithTwo, "phone-mic");
    const second = groupsWithTwo[1]?.ports.find((port) => port.kind === "phone-mic");
    if (second === undefined) throw new Error("Missing second input");
    expect(second.id).not.toBe(otherInput.id);
    const withTwo = { ...linked, targets: [virtualMic] };
    expect(setPortLink(withTwo, second, virtualMic)).toBe(withTwo);
  });

  it("creates uniquely named virtual targets and links them", () => {
    const firstResult = addVirtualTargetAndLink(EMPTY_ROUTING_STATE, input);
    expect(firstResult.target).toMatchObject({
      name: "Pixel 7 Pro mic",
      kind: "virtual-mic",
      direction: "mic",
    });
    expect(firstResult.state.links[0]?.targetId).toBe(firstResult.target.id);

    const secondResult = addVirtualTargetAndLink(firstResult.state, input);
    expect(secondResult.target.name).toBe("Pixel 7 Pro mic 2");
    expect(secondResult.target.id).not.toBe(firstResult.target.id);
    expect(secondResult.state.targets).toHaveLength(2);
    expect(secondResult.state.links).toHaveLength(1);
    expect(secondResult.state.links[0]?.targetId).toBe(secondResult.target.id);
  });

  it("names virtual targets from the port kind", () => {
    const bluetooth = groupsWithPhones({ "emulator-5554": BLUETOOTH_ROUTE });
    const btMic = findPort(bluetooth, "bluetooth-mic");
    const btOut = findPort(bluetooth, "bluetooth-out");
    const speaker = findPort(groups, "phone-speaker");
    const switchGroup = first(
      buildDeviceGroups({ devices: [], routes: {}, switches: [{ ip: "192.168.1.50" }] }),
    );
    const switchPort = first(switchGroup.ports);
    expect(virtualTargetName(btMic)).toBe("Pixel 7 Pro headset mic");
    expect(virtualTargetName(btOut)).toBe("Pixel 7 Pro headset");
    expect(virtualTargetName(speaker)).toBe("Pixel 7 Pro speaker");
    expect(virtualTargetName(switchPort)).toBe("Switch audio");
    const switchTarget = addVirtualTargetAndLink(EMPTY_ROUTING_STATE, switchPort).target;
    expect(switchTarget).toMatchObject({ name: "Switch audio", kind: "virtual-speaker", direction: "speaker" });
  });

  it("creates standalone virtual targets with unique names", () => {
    const one = addStandaloneVirtualTarget(EMPTY_ROUTING_STATE, "virtual-mic");
    expect(one.target).toMatchObject({ name: "Virtual mic", kind: "virtual-mic", direction: "mic" });
    const two = addStandaloneVirtualTarget(one.state, "virtual-mic");
    expect(two.target.name).toBe("Virtual mic 2");
    const speaker = addStandaloneVirtualTarget(two.state, "virtual-speaker");
    expect(speaker.target).toMatchObject({ name: "Virtual speaker", kind: "virtual-speaker", direction: "speaker" });
    expect(speaker.state.targets).toHaveLength(3);
  });

  it("merges virtual targets before existing outputs", () => {
    const plan = windowsPlan([
      endpoint("speakers-id", "Speakers", "playback"),
      endpoint("headphones-id", "Headphones", "playback"),
    ]);
    const virtual: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };
    const merged = mergeTargets([virtual], plan);
    expect(merged.map((target) => target.id)).toEqual([
      "virtual:mic",
      "existing:speakers-id",
      "existing:headphones-id",
    ]);
  });

  it("toggles target and device mutes without duplicates", () => {
    const mutedTarget = toggleTargetMute(EMPTY_ROUTING_STATE, "virtual:mic");
    expect(mutedTarget.mutedTargetIds).toEqual(["virtual:mic"]);
    expect(toggleTargetMute(mutedTarget, "virtual:mic").mutedTargetIds).toEqual([]);
    const mutedDevice = toggleDeviceMute(EMPTY_ROUTING_STATE, "emulator-5554");
    expect(mutedDevice.mutedDeviceKeys).toEqual(["emulator-5554"]);
    expect(toggleDeviceMute(mutedDevice, "emulator-5554").mutedDeviceKeys).toEqual([]);
  });
});

describe("device groups and filters", () => {
  it("filters by Android serial, Switch IP or Switch key", () => {
    const groups = buildDeviceGroups({
      devices: [READY_PHONE],
      routes: {},
      switches: [{ ip: "192.168.1.50" }],
    });
    expect(filterDeviceGroups(groups, undefined)).toHaveLength(2);
    expect(filterDeviceGroups(groups, "emulator-5554").map((group) => group.key)).toEqual(["emulator-5554"]);
    expect(filterDeviceGroups(groups, "192.168.1.50").map((group) => group.key)).toEqual([
      switchDeviceKey("192.168.1.50"),
    ]);
    expect(filterDeviceGroups(groups, switchDeviceKey("192.168.1.50"))).toHaveLength(1);
    expect(filterDeviceGroups(groups, "missing")).toEqual([]);
  });

  it("counts links for a device", () => {
    const groups = groupsWithPhones();
    const input = findPort(groups, "phone-mic");
    const output = findPort(groups, "phone-speaker");
    const mic: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };
    const speaker: PcTarget = {
      id: "virtual:speaker",
      name: "Pixel 7 Pro speaker",
      kind: "virtual-speaker",
      direction: "speaker",
    };
    let state = setPortLink(EMPTY_ROUTING_STATE, input, mic);
    state = setPortLink(state, output, speaker);
    expect(linkCountForDevice(state.links, groups, "emulator-5554")).toBe(2);
    expect(linkCountForDevice(state.links, groups, "other")).toBe(0);
  });
});

describe("deviceAudioStatus", () => {
  const groups = groupsWithPhones();
  const input = findPort(groups, "phone-mic");
  const mic: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };

  it("reports muted first, then live, linked and idle", () => {
    const linked = setPortLink(EMPTY_ROUTING_STATE, input, mic);
    const runtime = { phoneMic: RUNNING_MIC, phoneSpeaker: IDLE_SPEAKER };
    expect(deviceAudioStatus("emulator-5554", groups, EMPTY_ROUTING_STATE, runtime)).toBe("live");
    expect(deviceAudioStatus("emulator-5554", groups, linked, { phoneMic: IDLE_MIC, phoneSpeaker: IDLE_SPEAKER })).toBe(
      "linked",
    );
    expect(deviceAudioStatus("emulator-5554", groups, linked, runtime)).toBe("live");
    expect(
      deviceAudioStatus(
        "emulator-5554",
        groups,
        toggleDeviceMute(linked, "emulator-5554"),
        runtime,
      ),
    ).toBe("muted");
    expect(deviceAudioStatus("emulator-5554", groups, EMPTY_ROUTING_STATE, runtime)).toBe("live");
  });

  it("uses phone speaker state and supports a Switch key without groups", () => {
    const runtime = { phoneMic: IDLE_MIC, phoneSpeaker: RUNNING_SPEAKER };
    expect(deviceAudioStatus("emulator-5554", groups, EMPTY_ROUTING_STATE, runtime)).toBe("live");
    const switchKey = switchDeviceKey("192.168.1.50");
    const switchState = {
      ...EMPTY_ROUTING_STATE,
      links: [{ id: "a", portId: `${switchKey}:switch-out`, targetId: "virtual:switch" }],
    };
    expect(deviceAudioStatus(switchKey, [], switchState, runtime)).toBe("linked");
    expect(deviceAudioStatus("emulator-5554", [], EMPTY_ROUTING_STATE, runtime)).toBe("live");
    expect(deviceAudioStatus("another-phone", [], EMPTY_ROUTING_STATE, runtime)).toBe("idle");
  });
});

describe("desiredAudioHelpers", () => {
  const groups = buildDeviceGroups({
    devices: [READY_PHONE, SECOND_PHONE],
    routes: {},
    switches: [{ ip: "192.168.1.50" }],
  });
  const phoneMic = findPort(groups, "phone-mic");
  const phoneSpeaker = findPort(groups, "phone-speaker");
  const switchOut = findPort(groups, "switch-out");
  const mic: PcTarget = { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" };
  const speaker: PcTarget = {
    id: "virtual:speaker",
    name: "Pixel 7 Pro speaker",
    kind: "virtual-speaker",
    direction: "speaker",
  };
  const switchSpeaker: PcTarget = {
    id: "virtual:switch",
    name: "Switch audio",
    kind: "virtual-speaker",
    direction: "speaker",
  };

  it("picks the first unmuted Android input and output links", () => {
    let state = setPortLink(EMPTY_ROUTING_STATE, phoneMic, mic);
    state = setPortLink(state, phoneSpeaker, speaker);
    state = setPortLink(state, switchOut, switchSpeaker);
    expect(desiredAudioHelpers(groups, state)).toEqual({
      phoneMic: { serial: "emulator-5554", portId: phoneMic.id },
      phoneSpeaker: { serial: "emulator-5554", portId: phoneSpeaker.id },
    });
  });

  it("skips muted targets and muted devices", () => {
    let state = setPortLink(EMPTY_ROUTING_STATE, phoneMic, mic);
    state = setPortLink(state, phoneSpeaker, speaker);
    const mutedTarget = toggleTargetMute(state, "virtual:mic");
    expect(desiredAudioHelpers(groups, mutedTarget).phoneMic).toBeUndefined();
    expect(desiredAudioHelpers(groups, mutedTarget).phoneSpeaker?.serial).toBe("emulator-5554");
    const mutedDevice = toggleDeviceMute(state, "emulator-5554");
    expect(desiredAudioHelpers(groups, mutedDevice)).toEqual({});
  });

  it("uses the next link when the first one is muted and ignores the Switch", () => {
    const secondMic = findPort([first(groups.slice(1))], "phone-mic");
    let state = setPortLink(EMPTY_ROUTING_STATE, phoneMic, mic);
    const secondTarget: PcTarget = { id: "virtual:mic-2", name: "Galaxy S24 mic", kind: "virtual-mic", direction: "mic" };
    state = setPortLink(state, secondMic, secondTarget);
    state = toggleTargetMute(state, "virtual:mic");
    expect(desiredAudioHelpers(groups, state).phoneMic).toEqual({
      serial: "192.168.1.20:5555",
      portId: secondMic.id,
    });
  });
});

describe("parseRoutingState", () => {
  it("returns an empty state for malformed input", () => {
    expect(parseRoutingState(undefined)).toEqual(EMPTY_ROUTING_STATE);
    expect(parseRoutingState("nope")).toEqual(EMPTY_ROUTING_STATE);
    expect(parseRoutingState({ targets: "x", links: 4 })).toEqual(EMPTY_ROUTING_STATE);
  });

  it("keeps valid virtual targets, links (including existing outputs) and mutes", () => {
    const raw = {
      targets: [
        { id: "virtual:mic", name: "Pixel 7 Pro mic", kind: "virtual-mic", direction: "mic" },
        { id: "virtual:speaker", name: "Switch audio", kind: "virtual-speaker", direction: "speaker" },
        { id: "bad", name: "Bad", kind: "existing-output", direction: "speaker" },
        { id: "bad2", name: "Mismatch", kind: "virtual-mic", direction: "speaker" },
        { id: "virtual:mic", name: "Duplicate", kind: "virtual-mic", direction: "mic" },
      ],
      links: [
        { id: "l1", portId: "emulator-5554:phone-mic", targetId: "virtual:mic" },
        { id: "l2", portId: "emulator-5554:phone-speaker", targetId: "existing:speakers-id" },
        { id: "l3", portId: "emulator-5554:phone-mic", targetId: "virtual:speaker" },
        { id: "l4", portId: "other:phone-mic", targetId: "virtual:mic" },
        { portId: "other:phone-speaker", targetId: "virtual:speaker" },
        { id: "bad-link", portId: "x:phone-mic", targetId: "missing" },
      ],
      mutedTargetIds: ["virtual:mic", "virtual:mic", 42],
      mutedDeviceKeys: ["emulator-5554"],
    };
    const parsed = parseRoutingState(raw);
    expect(parsed.targets.map((target) => target.id)).toEqual(["virtual:mic", "virtual:speaker"]);
    expect(parsed.links).toEqual([
      { id: "l1", portId: "emulator-5554:phone-mic", targetId: "virtual:mic" },
      { id: "l2", portId: "emulator-5554:phone-speaker", targetId: "existing:speakers-id" },
      {
        id: "other:phone-speaker->virtual:speaker",
        portId: "other:phone-speaker",
        targetId: "virtual:speaker",
      },
    ]);
    expect(parsed.mutedTargetIds).toEqual(["virtual:mic"]);
    expect(parsed.mutedDeviceKeys).toEqual(["emulator-5554"]);
  });
});
