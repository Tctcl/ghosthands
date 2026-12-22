import { describe, expect, it } from "vitest";
import {
  buildAudioSetupPlan,
  classifyAudioEndpointName,
  mergeLinuxAudioSnapshot,
  parseBluetoothManagerDevices,
  parsePactlDefault,
  parsePactlShortList,
  parsePhoneAudioRoute,
  parsePwDump,
  parseWindowsAudioOutput,
} from "./audio.js";

const WINDOWS_PROBE = [
  "ENDPOINT\tplayback\t{0.0.0.00000000}.{speakers}\tSpeakers (Realtek(R) Audio)",
  "ENDPOINT\tplayback\t{0.0.0.00000000}.{cable-in}\tCABLE Input (VB-Audio Virtual Cable)",
  "ENDPOINT\trecording\t{0.0.1.00000000}.{mic}\tMicrophone Array (Realtek(R) Audio)",
  "ENDPOINT\trecording\t{0.0.1.00000000}.{cable-out}\tCABLE Output (VB-Audio Virtual Cable)",
  "DEFAULT\tplayback\tconsole\t{0.0.0.00000000}.{speakers}\tSpeakers (Realtek(R) Audio)",
  "DEFAULT\tplayback\tcommunications\t{0.0.0.00000000}.{speakers}\tSpeakers (Realtek(R) Audio)",
  "DEFAULT\trecording\tconsole\t{0.0.1.00000000}.{mic}\tMicrophone Array (Realtek(R) Audio)",
  "DEFAULT\trecording\tcommunications\t{0.0.1.00000000}.{mic}\tMicrophone Array (Realtek(R) Audio)",
].join("\n");

const PW_DUMP = JSON.stringify([
  {
    type: "PipeWire:Interface:Node",
    info: {
      props: {
        "node.name": "alsa_output.pci-0000_00_1f.3.analog-stereo",
        "node.description": "Built-in Audio Analog Stereo",
        "media.class": "Audio/Sink",
      },
    },
  },
  {
    type: "PipeWire:Interface:Node",
    info: {
      props: {
        "node.name": "ghosthands_phone_mic_sink",
        "node.description": "Ghosthands phone mic",
        "media.class": "Audio/Sink",
      },
    },
  },
  {
    type: "PipeWire:Interface:Node",
    info: {
      props: {
        "node.name": "ghosthands_phone_mic",
        "node.description": "Ghosthands phone mic",
        "media.class": "Audio/Source",
      },
    },
  },
]);

describe("Windows audio probe parsing", () => {
  it("finds endpoints, VB-Cable, defaults and the communications defaults", () => {
    const snapshot = parseWindowsAudioOutput(WINDOWS_PROBE);
    expect(snapshot.endpoints).toHaveLength(4);
    expect(snapshot.endpoints.filter((endpoint) => endpoint.isCable)).toHaveLength(2);
    expect(snapshot.endpoints.find((endpoint) => endpoint.isCableInput)?.id).toBe("{0.0.0.00000000}.{cable-in}");
    expect(snapshot.endpoints.find((endpoint) => endpoint.isCableOutput)?.direction).toBe("recording");
    expect(snapshot.defaults).toEqual({
      playback: "Speakers (Realtek(R) Audio)",
      recording: "Microphone Array (Realtek(R) Audio)",
      communicationsPlayback: "Speakers (Realtek(R) Audio)",
      communicationsRecording: "Microphone Array (Realtek(R) Audio)",
    });
  });

  it("tolerates empty, partial and malformed output", () => {
    expect(parseWindowsAudioOutput("")).toEqual({ endpoints: [], defaults: {} });
    const partial = parseWindowsAudioOutput(
      "ENDPOINT\tbogus\tx\tIgnored\nENDPOINT\tplayback\t{id}\tSpeakers\nDEFAULT\tplayback\tconsole\n",
    );
    expect(partial.endpoints).toHaveLength(1);
    expect(partial.defaults).toEqual({});
  });

  it("notes when CABLE is already a default and never plans to change defaults", () => {
    const snapshot = parseWindowsAudioOutput(
      [
        "ENDPOINT\tplayback\t{id-cable}\tCABLE Input (VB-Audio Virtual Cable)",
        "ENDPOINT\trecording\t{id-out}\tCABLE Output (VB-Audio Virtual Cable)",
        "DEFAULT\tplayback\tconsole\t{id-cable}\tCABLE Input (VB-Audio Virtual Cable)",
        "DEFAULT\trecording\tcommunications\t{id-out}\tCABLE Output (VB-Audio Virtual Cable)",
      ].join("\n"),
    );
    const plan = buildAudioSetupPlan({
      platform: "win32",
      scanOk: true,
      windows: snapshot,
      options: {
        windowsAudioHelper: true,
        phoneAudioDex: true,
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
    expect(plan.cableInUseAsDefault).toBe(true);
    expect(plan.cableDefaultRoles).toEqual(["playback", "communicationsRecording"]);
    expect(plan.notes.join(" ")).toMatch(/already your default playback device/);
    expect(plan.notes.join(" ")).toMatch(/will not change it/);
    expect(plan.willNotTouch).toContain("The Windows default playback and recording devices.");
    expect(plan.willNotTouch).toContain("The Windows default communications devices.");
  });

  it("reports what exists, what Ghosthands would add and readiness", () => {
    const snapshot = parseWindowsAudioOutput(WINDOWS_PROBE);
    const plan = buildAudioSetupPlan({
      platform: "win32",
      scanOk: true,
      windows: snapshot,
      options: {
        windowsAudioHelper: true,
        phoneAudioDex: false,
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
    expect(plan.exists.cableInput).toBe(true);
    expect(plan.exists.cableOutput).toBe(true);
    expect(plan.exists.cableInstalled).toBe(true);
    expect(plan.ready).toEqual({ phoneMic: true, phoneSpeaker: false });
    expect(plan.wouldAdd.join(" ")).toMatch(/CABLE Input/);
    expect(plan.wouldAdd.join(" ")).toMatch(/phone speaker/);
    expect(plan.notes.join(" ")).toMatch(/Phone speaker needs the helper built: run pnpm build:phone-audio/);
  });

  it("points to VB-Cable when it is missing", () => {
    const plan = buildAudioSetupPlan({
      platform: "win32",
      scanOk: true,
      windows: parseWindowsAudioOutput(
        "ENDPOINT\tplayback\t{spk}\tSpeakers\nENDPOINT\trecording\t{mic}\tMicrophone\n",
      ),
      options: {
        windowsAudioHelper: true,
        phoneAudioDex: true,
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
    expect(plan.exists.cableInstalled).toBe(false);
    expect(plan.ready.phoneMic).toBe(false);
    expect(plan.notes.join(" ")).toMatch(/Install VB-Cable/);
    expect(plan.wouldAdd.join(" ")).toMatch(/wait until VB-Cable/);
  });

  it("classifies cable endpoint names with casing and spacing variants", () => {
    expect(classifyAudioEndpointName("cable_input")).toEqual({
      isCableInput: true,
      isCableOutput: false,
      isCable: true,
    });
    expect(classifyAudioEndpointName("CABLE  Output (VB-Audio)")).toMatchObject({
      isCableInput: false,
      isCableOutput: true,
      isCable: true,
    });
    expect(classifyAudioEndpointName("Speakers").isCable).toBe(false);
  });
});

describe("Linux pactl and pw-dump parsing", () => {
  const sinks = [
    "0\talsa_output.pci-0000_00_1f.3.analog-stereo\tPipeWire\ts16le 2ch 48000Hz\tRUNNING",
    "61\tghosthands_phone_mic_sink\tPipeWire\ts16le 2ch 48000Hz\tSUSPENDED",
  ].join("\n");
  const sources = [
    "0\talsa_output.pci-0000_00_1f.3.analog-stereo.monitor\tPipeWire\ts16le 2ch 48000Hz\tRUNNING",
    "62\tghosthands_phone_mic\tPipeWire\ts16le 2ch 48000Hz\tRUNNING",
  ].join("\n");

  it("parses short lists and default names", () => {
    expect(parsePactlShortList(sinks).map((entry) => entry.name)).toEqual([
      "alsa_output.pci-0000_00_1f.3.analog-stereo",
      "ghosthands_phone_mic_sink",
    ]);
    expect(parsePactlShortList("")).toEqual([]);
    expect(parsePactlDefault("alsa_output.pci-0000_00_1f.3.analog-stereo\n")).toBe(
      "alsa_output.pci-0000_00_1f.3.analog-stereo",
    );
    expect(parsePactlDefault("\n  \n")).toBeUndefined();
  });

  it("parses pw-dump nodes for descriptions and Audio Sink/Source types", () => {
    const nodes = parsePwDump(PW_DUMP);
    expect(nodes.map((node) => node.name)).toEqual([
      "alsa_output.pci-0000_00_1f.3.analog-stereo",
      "ghosthands_phone_mic_sink",
      "ghosthands_phone_mic",
    ]);
    expect(parsePwDump("not json")).toEqual([]);
    expect(parsePwDump("[]")).toEqual([]);
  });

  it("merges pactl and pw-dump and marks the existing Ghosthands phone mic source", () => {
    const snapshot = mergeLinuxAudioSnapshot({
      sinks,
      sources,
      defaultSink: "alsa_output.pci-0000_00_1f.3.analog-stereo",
      defaultSource: "alsa_output.pci-0000_00_1f.3.analog-stereo.monitor",
      pwDump: PW_DUMP,
    });
    expect(snapshot.defaultSink).toBe("alsa_output.pci-0000_00_1f.3.analog-stereo");
    expect(snapshot.sinks[0]?.description).toBe("Built-in Audio Analog Stereo");
    expect(snapshot.sinks[0]?.isDefault).toBe(true);
    expect(snapshot.sources.find((source) => source.name === "ghosthands_phone_mic")?.isGhosthandsPhoneMic).toBe(true);
    expect(snapshot.sources[0]?.isMonitor).toBe(true);
  });

  it("builds a Linux plan that never changes the default sink or source", () => {
    const linux = mergeLinuxAudioSnapshot({
      sinks,
      sources,
      defaultSink: "alsa_output.pci-0000_00_1f.3.analog-stereo",
      defaultSource: "alsa_output.pci-0000_00_1f.3.analog-stereo.monitor",
      pwDump: PW_DUMP,
    });
    const plan = buildAudioSetupPlan({
      platform: "linux",
      scanOk: true,
      linux,
      options: {
        windowsAudioHelper: false,
        phoneAudioDex: true,
        tools: { pactl: true, pwDump: true, pwCat: true, pacat: false, parec: true },
      },
    });
    expect(plan.exists.phoneMicSource).toBe(true);
    expect(plan.cableInUseAsDefault).toBe(false);
    expect(plan.ready).toEqual({ phoneMic: true, phoneSpeaker: true });
    expect(plan.wouldAdd.join(" ")).toMatch(/PipeWire null sink and remap source named "Ghosthands phone mic"/);
    expect(plan.wouldAdd.join(" ")).toMatch(/parec/);
    expect(plan.willNotTouch).toContain("The default PipeWire or PulseAudio sink and source.");
    expect(plan.notes.join(" ")).toMatch(/already exists/);
  });

  it("explains missing Linux tools and the phone audio helper", () => {
    const plan = buildAudioSetupPlan({
      platform: "linux",
      scanOk: true,
      linux: { sinks: [], sources: [] },
      options: {
        windowsAudioHelper: false,
        phoneAudioDex: false,
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
    expect(plan.ready).toEqual({ phoneMic: false, phoneSpeaker: false });
    expect(plan.notes.join(" ")).toMatch(/pactl was not found/);
    expect(plan.notes.join(" ")).toMatch(/pw-cat or pacat was not found/);
    expect(plan.notes.join(" ")).toMatch(/parec was not found/);
    expect(plan.notes.join(" ")).toMatch(/pnpm build:phone-audio/);
  });
});

describe("phone Bluetooth audio route parsing", () => {
  const BLUETOOTH = [
    "Bluetooth Manager Service",
    "  A2dpService:",
    "    mActiveDevice=AA:BB:CC:DD:EE:FF",
    "    A2DP connected",
    "  Bonded devices:",
    "    AA:BB:CC:DD:EE:FF: Pixel Buds",
  ].join("\n");

  it("reports Pixel Buds when A2DP is the active route", () => {
    expect(parseBluetoothManagerDevices(BLUETOOTH)).toMatchObject({
      activeAddress: "AA:BB:CC:DD:EE:FF",
      connected: true,
    });
    const route = parsePhoneAudioRoute(
      "AudioService:\n  device: TYPE_BLUETOOTH_A2DP\n  TYPE_BUILTIN_SPEAKER available\n",
      BLUETOOTH,
    );
    expect(route).toEqual({
      kind: "bluetooth",
      playing: true,
      bluetoothActive: true,
      deviceName: "Pixel Buds",
      address: "AA:BB:CC:DD:EE:FF",
      label: "Playing on Pixel Buds",
    });
  });

  it("uses bluetooth_manager when the audio dump has no active device line", () => {
    const route = parsePhoneAudioRoute("AudioService: players\n", BLUETOOTH);
    expect(route.kind).toBe("bluetooth");
    expect(route.label).toBe("Playing on Pixel Buds");
  });

  it("reports wired, USB and speaker routes", () => {
    expect(parsePhoneAudioRoute("AudioDeviceInfo TYPE_WIRED_HEADSET", "").label).toBe(
      "Playing on wired headphones",
    );
    expect(parsePhoneAudioRoute("AudioDeviceInfo TYPE_USB_HEADSET", "").kind).toBe("usb");
    expect(parsePhoneAudioRoute("AudioDeviceInfo TYPE_BUILTIN_SPEAKER", "").label).toContain("phone speaker");
    expect(parsePhoneAudioRoute("", "")).toEqual({
      kind: "unknown",
      playing: false,
      bluetoothActive: false,
      label: "Audio route unknown",
    });
  });

  it("handles Bluetooth names in parentheses and a missing device name", () => {
    expect(
      parsePhoneAudioRoute(
        "device: TYPE_BLUETOOTH_A2DP",
        "Connected device 11:22:33:44:55:66 (Galaxy Buds)\nA2DP connected",
      ).label,
    ).toBe("Playing on Galaxy Buds");
    const unnamed = parsePhoneAudioRoute("device: TYPE_BLUETOOTH_A2DP\nA2DP connected", "A2DP connected");
    expect(unnamed.kind).toBe("bluetooth");
    expect(unnamed.label).toBe("Playing on Bluetooth audio");
  });
});
