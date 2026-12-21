import { execFile } from "node:child_process";
import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";
import type { AudioFormat, AudioFrame, AudioSinkBackend } from "./backend.js";
import { parseVbCableOutput, type VbCableDevices } from "./detect.js";

export interface WindowsAudioEnvironment {
  /** Returns one sound device name per line. Injected in tests. */
  readonly queryDevices: () => Promise<string>;
  readonly guideUrl?: string | undefined;
}

/** Lists present audio endpoints through PowerShell with an argument array, never a shell string. */
export function queryWindowsSoundDevices(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-PnpDevice -Class AudioEndpoint -PresentOnly | Select-Object -ExpandProperty FriendlyName",
      ],
      { encoding: "utf8", timeout: 8_000, windowsHide: true },
      (error, stdout, stderr) => {
        if (error !== null) {
          reject(new Error(`Could not read the Windows sound devices${stderr.trim() === "" ? "" : `: ${stderr.trim()}`}`, { cause: error }));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

/** Windows virtual microphone through VB-Cable: detects CABLE Input before allowing a start. */
export class WindowsVbCableAudioBackend implements AudioSinkBackend {
  readonly kind = "vb-cable";
  private started = false;

  constructor(private readonly env: WindowsAudioEnvironment) {}

  async detect(): Promise<VbCableDevices | undefined> {
    try {
      return parseVbCableOutput(await this.env.queryDevices());
    } catch {
      return undefined;
    }
  }

  async available(): Promise<Availability> {
    const found = await this.detect();
    if (found === undefined) {
      return {
        available: false,
        backend: "vb-cable",
        reason: "Could not read the Windows sound devices to look for VB-Cable. Try again.",
        guideUrl: this.env.guideUrl ?? CAMERA_GUIDE_URL,
      };
    }
    if (!found.cableInput) {
      return {
        available: false,
        backend: "vb-cable",
        reason: "VB-Cable was not found (CABLE Input is missing). Install VB-Cable from VB-Audio, then try again.",
        guideUrl: this.env.guideUrl ?? CAMERA_GUIDE_URL,
      };
    }
    return { available: true, backend: "vb-cable" };
  }

  async start(format: AudioFormat): Promise<void> {
    const state = await this.available();
    if (!state.available) throw new Error(state.reason ?? "VB-Cable is not available.");
    if (format.encoding !== "s16le") throw new Error(`VB-Cable needs signed 16-bit PCM, not ${format.encoding}.`);
    this.started = true;
  }

  pushFrame(_frame: AudioFrame): void {
    if (!this.started) throw new Error("Start the VB-Cable audio backend first.");
    // Streaming into CABLE Input waits for the Windows audio helper; frames are dropped for now.
  }

  stop(): void {
    this.started = false;
  }
}
