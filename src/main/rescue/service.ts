import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import type {
  ChooseFolderResult,
  EmulatorCreateResult,
  EmulatorInfo,
  FastbootIdentifyResult,
  FastbootRebootResult,
  PullFolderResult,
  RescueActionResult,
  RescueCopyProgress,
  RescueEmulatorProgress,
  RescueProgress,
  RescueRehearsalProgress,
  SdcardListResult,
  SpeechInfo,
  SystemImageInfo,
  WifiConnectInput,
  WifiPairInput,
} from "../../shared/rescue.js";
import type { MacroRunResult } from "../../shared/macros.js";
import type {
  ConnectActionOutcome,
  ConnectAdbInfo,
  MdnsServicesResult,
  QrPairInput,
  QrPairResult,
  UsbDetectResult,
} from "../../shared/connect.js";
import type { WifiDevice } from "../../shared/wifi.js";
import type { AdbRunner } from "../adb.js";
import { listMdnsServices } from "../connect/mdns.js";
import { pairWithQr } from "../connect/pair-qr.js";
import { connectManual as connectManualWifi, switchWiredToWifi } from "../connect/switch-wifi.js";
import { detectUsbDevices } from "../connect/usb.js";
import { buildEmulatorInfo, planTwin, runSdkTool, type SdkTools } from "../emulator.js";
import { createFastbootRunner, fastbootPathFor, identifyFastboot, rebootFromFastboot } from "../fastboot.js";
import { formatBytes, localFolderName, parseAdbPullOutput, parseSdcardFolders } from "./files.js";
import { connectWifi, pairAndConnect } from "../wifi.js";

export interface RescueServiceOptions {
  readonly runAdb: AdbRunner;
  readonly getAdbPath: () => string;
  readonly platform: NodeJS.Platform;
  readonly sdk: () => {
    readonly root: string | undefined;
    readonly tools: SdkTools;
    readonly images: readonly SystemImageInfo[];
  };
  readonly speech: {
    readonly info: SpeechInfo;
    readonly speak: (text: string) => Promise<void>;
  };
  /** Opens the native folder picker in the window's main process. */
  readonly chooseFolder: () => Promise<ChooseFolderResult>;
  readonly onWifiConnected?: (serial: string) => void;
  /** Remembered Wi-Fi devices, shared with the window's device settings. */
  readonly wifi?: {
    readonly list: () => WifiDevice[];
    readonly setEnabled: (address: string, enabled: boolean) => WifiDevice[];
    readonly forget: (address: string) => WifiDevice[];
  };
  readonly now?: () => Date;
  readonly log?: (line: string) => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** PC-side rescue operations shared by the Rescue page IPC and the MCP/API rescue actions. */
export class RescueService {
  private readonly children = new Set<ChildProcess>();
  private pullDestination: string | undefined;
  private copy: RescueCopyProgress = { active: false, index: 0, total: 0, results: [] };
  private rehearsal: RescueRehearsalProgress = { active: false };
  private emulator: RescueEmulatorProgress = { active: false };
  private readonly now: () => Date;

  constructor(private readonly options: RescueServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async fastbootIdentify(serial?: string): Promise<FastbootIdentifyResult> {
    try {
      const runFastboot = createFastbootRunner(fastbootPathFor(this.options.getAdbPath()));
      return { ok: true, info: await identifyFastboot(runFastboot, serial) };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async fastbootReboot(serial: string): Promise<FastbootRebootResult> {
    try {
      await rebootFromFastboot(createFastbootRunner(fastbootPathFor(this.options.getAdbPath())), serial);
      return { ok: true, message: `Rebooted ${serial}. The phone leaves the bootloader and starts Android.` };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  emulatorInfo(product?: string): EmulatorInfo {
    const { root, tools, images } = this.options.sdk();
    return buildEmulatorInfo(root, tools, images, product);
  }

  async emulatorCreate(product?: string): Promise<EmulatorCreateResult> {
    const { root, tools, images } = this.options.sdk();
    if (root === undefined) {
      return {
        ok: false,
        error: "Android SDK was not found. Install Android Studio, or set ANDROID_HOME to the Android SDK folder.",
      };
    }
    if (tools.avdmanagerPath === undefined) {
      return {
        ok: false,
        error: "avdmanager was not found in the SDK. Install Android SDK command-line tools (cmdline-tools;latest) with sdkmanager.",
      };
    }
    if (tools.emulatorPath === undefined) {
      return { ok: false, error: "The Android emulator was not found in the SDK. Install it with sdkmanager \"emulator\"." };
    }
    const plan = planTwin(images, product);
    if (!plan.ok) return { ok: false, error: plan.error, sdkmanagerCommand: plan.sdkmanagerCommand };
    this.emulator = { active: true, avdName: plan.avdName, message: `Creating ${plan.avdName}.` };
    try {
      try {
        await runSdkTool(tools.avdmanagerPath, plan.createArgs, { platform: this.options.platform });
      } catch (error) {
        if (plan.profile.id === "pixel") throw error;
        const fallbackArgs = plan.createArgs.map((arg) => (arg === plan.profile.id ? "pixel" : arg));
        await runSdkTool(tools.avdmanagerPath, fallbackArgs, { platform: this.options.platform });
      }
      const child = spawn(tools.emulatorPath, [...plan.emulatorArgs], { windowsHide: true, stdio: "ignore" });
      this.children.add(child);
      child.once("exit", () => this.children.delete(child));
      child.once("error", (error) => {
        this.children.delete(child);
        this.options.log?.(`Could not start the Android emulator: ${errorText(error)}`);
      });
      child.unref();
      const message = `Created ${plan.avdName} with Android ${plan.image.apiLevel} (${plan.profile.name}) and started it. It appears in the device list as emulator-5554 after it boots.`;
      this.emulator = { active: false, avdName: plan.avdName, message };
      return { ok: true, avdName: plan.avdName, message };
    } catch (error) {
      const message = `Could not create the emulator twin: ${errorText(error)}`;
      this.emulator = { active: false, avdName: plan.avdName, message };
      return { ok: false, error: message };
    }
  }

  async listFolders(serial: string): Promise<SdcardListResult> {
    try {
      const listing = await this.options.runAdb(["-s", serial, "shell", "ls", "-1p", "/sdcard"], { timeoutMs: 15_000 });
      let whatsapp = false;
      try {
        await this.options.runAdb(
          ["-s", serial, "shell", "ls", "-1", "/sdcard/Android/media/com.whatsapp/WhatsApp/Media"],
          { timeoutMs: 10_000 },
        );
        whatsapp = true;
      } catch {
        whatsapp = false;
      }
      return { ok: true, folders: parseSdcardFolders(listing.toString("utf8"), whatsapp) };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async chooseFolder(): Promise<ChooseFolderResult> {
    const picked = await this.options.chooseFolder();
    if (picked.ok) this.pullDestination = picked.path;
    return picked;
  }

  /** The folder the user picked in the app, if any. Agents can never set a PC path. */
  destination(): string | undefined {
    return this.pullDestination;
  }

  async pullFolder(serial: string, folder: string): Promise<PullFolderResult> {
    const destination = this.pullDestination;
    if (destination === undefined) {
      return { ok: false, folder, error: "Choose a PC folder before copying files." };
    }
    this.copy = { active: true, serial, folder, index: 1, total: 1, results: [] };
    try {
      const output = await this.options.runAdb(["-s", serial, "pull", `/sdcard/${folder}`, destination], {
        timeoutMs: 10 * 60_000,
      });
      const summary = parseAdbPullOutput(output.toString("utf8"));
      const sizeText = summary.bytes === undefined ? "" : ` (${formatBytes(summary.bytes)})`;
      const copiedTo = join(destination, localFolderName(folder));
      const result: PullFolderResult = {
        ok: true,
        folder,
        filesPulled: summary.filesPulled,
        filesSkipped: summary.filesSkipped,
        ...(summary.bytes === undefined ? {} : { bytes: summary.bytes }),
        message: `Copied ${summary.filesPulled} file${summary.filesPulled === 1 ? "" : "s"}${sizeText} from /sdcard/${folder} to ${copiedTo}.`,
      };
      this.copy = { active: false, serial, folder, index: 1, total: 1, results: [result] };
      return result;
    } catch (error) {
      const result: PullFolderResult = { ok: false, folder, error: errorText(error) };
      this.copy = { active: false, serial, folder, index: 1, total: 1, results: [result] };
      return result;
    }
  }

  speechInfo(): SpeechInfo {
    return this.options.speech.info;
  }

  async speak(text: string): Promise<RescueActionResult> {
    try {
      await this.options.speech.speak(text);
      return { ok: true, message: "Spoke the voice step on the PC." };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  }

  async wifiPair(input: WifiPairInput): Promise<RescueActionResult> {
    const result = await pairAndConnect(this.options.runAdb, input);
    if (result.ok && result.serial !== undefined) this.options.onWifiConnected?.(result.serial);
    return result;
  }

  async wifiConnect(input: WifiConnectInput): Promise<RescueActionResult> {
    const result = await connectWifi(this.options.runAdb, input);
    if (result.ok && result.serial !== undefined) this.options.onWifiConnected?.(result.serial);
    return result;
  }

  async connectAdbInfo(): Promise<ConnectAdbInfo> {
    const adbPath = this.options.getAdbPath();
    try {
      const version = (await this.options.runAdb(["version"], { timeoutMs: 4000 })).toString("utf8").trim();
      return {
        adbPath,
        platform: this.options.platform,
        ...(version === "" ? {} : { version }),
      };
    } catch (error) {
      return { adbPath, platform: this.options.platform, error: errorText(error) };
    }
  }

  detectUsbDevices(): Promise<UsbDetectResult> {
    return detectUsbDevices({ platform: this.options.platform });
  }

  listMdnsServices(): Promise<MdnsServicesResult> {
    return listMdnsServices(this.options.runAdb);
  }

  pairWithQr(input: QrPairInput): Promise<QrPairResult> {
    return pairWithQr(this.options.runAdb, input, {
      remember: (address) => this.options.onWifiConnected?.(address),
    });
  }

  switchWiredToWifi(serial: string): Promise<ConnectActionOutcome> {
    return switchWiredToWifi(this.options.runAdb, serial, {
      remember: (address) => this.options.onWifiConnected?.(address),
    });
  }

  connectManual(address: string): Promise<ConnectActionOutcome> {
    return connectManualWifi(this.options.runAdb, address, {
      remember: (remembered) => this.options.onWifiConnected?.(remembered),
    });
  }

  listWifiDevices(): WifiDevice[] {
    return this.options.wifi?.list() ?? [];
  }

  setWifiDeviceEnabled(address: string, enabled: boolean): WifiDevice[] {
    return this.options.wifi?.setEnabled(address, enabled) ?? [];
  }

  forgetWifiDevice(address: string): WifiDevice[] {
    return this.options.wifi?.forget(address) ?? [];
  }

  recordRehearsal(result: MacroRunResult): void {
    this.rehearsal = {
      active: false,
      last: {
        macroName: result.macroName,
        ...(result.serial === undefined ? {} : { serial: result.serial }),
        completed: result.completed,
        stepsRun: result.stepsRun,
        totalSteps: result.totalSteps,
        ...(result.failedStep === undefined ? {} : { failedStep: result.failedStep }),
        at: this.now().toISOString(),
      },
    };
  }

  progress(): RescueProgress {
    return { copy: this.copy, rehearsal: this.rehearsal, emulator: this.emulator };
  }

  stop(): void {
    for (const child of this.children) child.kill();
    this.children.clear();
  }
}
