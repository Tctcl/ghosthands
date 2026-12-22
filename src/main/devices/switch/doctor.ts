import type {
  DeviceDoctor,
  DoctorCheck,
  DoctorFixOutcome,
  DoctorTarget,
} from "../../../shared/devices.js";
import {
  SWITCH_HOMEBREW_FIX_ID,
  type SwitchCapabilities,
  type SwitchUpdateCheck,
} from "../../../shared/switch.js";
import { HOMEBREW_MODE_EXPLANATION, hasTitleTakeoverKey } from "./homebrew.js";

/** Pure Switch doctor check builder. Tests use snapshots; the service fills them from probes. */

export const SWITCH_DOCTOR_CHECK_IDS = [
  "switch_sys_botbase",
  "switch_sysdvr",
  "switch_ftpd",
  "switch_hbmenu",
  "switch_takeover_key",
  "switch_atmosphere_current",
] as const;

export type SwitchDoctorCheckId = (typeof SWITCH_DOCTOR_CHECK_IDS)[number];

export interface SwitchDoctorSnapshot {
  readonly capabilities: SwitchCapabilities;
  readonly update?: SwitchUpdateCheck;
  readonly updateError?: string;
  readonly folderChosen: boolean;
  readonly hbmenuPresent: boolean;
  readonly overrideConfig?: string;
}

export function buildSwitchDoctorChecks(snapshot: SwitchDoctorSnapshot): DoctorCheck[] {
  const probe = snapshot.capabilities.probe;
  const checks: DoctorCheck[] = [];

  checks.push(
    probe.sysBotbaseVersion === undefined
      ? {
          id: "switch_sys_botbase",
          title: "sys-botbase reachable",
          status: "fail",
          explanation: "sys-botbase did not answer on TCP port 6000. Install sys-botbase on the Switch and check the IP address, then try again.",
        }
      : {
          id: "switch_sys_botbase",
          title: "sys-botbase reachable",
          status: "ok",
          explanation: `sys-botbase ${probe.sysBotbaseVersion} answered on port 6000.`,
        },
  );

  checks.push(
    probe.sysDvrModes === undefined || probe.sysDvrModes.length === 0
      ? {
          id: "switch_sysdvr",
          title: "SysDVR ready",
          status: "warn",
          explanation: "SysDVR is not streaming on port 9911 or 6666. Install SysDVR and start TCP bridge or RTSP mode to use the Switch screen.",
        }
      : {
          id: "switch_sysdvr",
          title: "SysDVR ready",
          status: "ok",
          explanation: `SysDVR is ready in ${probe.sysDvrModes.join(" and ")} mode.`,
        },
  );

  checks.push(
    probe.ftpd === true
      ? {
          id: "switch_ftpd",
          title: "ftpd reachable",
          status: "ok",
          explanation: "ftpd answered on port 5000, so file browsing and copies work.",
        }
      : {
          id: "switch_ftpd",
          title: "ftpd reachable",
          status: "warn",
          explanation: "ftpd did not answer on port 5000. Start ftpd on the Switch to browse files and back up saves.",
        },
  );

  if (!snapshot.folderChosen) {
    checks.push({
      id: "switch_hbmenu",
      title: "Homebrew menu files",
      status: "fail",
      explanation: `Choose the Switch SD card folder in Ghosthands so it can check hbmenu.nro and the title takeover key. ${HOMEBREW_MODE_EXPLANATION}`,
      fixActionId: SWITCH_HOMEBREW_FIX_ID,
    });
    checks.push({
      id: "switch_takeover_key",
      title: "Title takeover key",
      status: "fail",
      explanation: `Choose the Switch SD card folder first. ${HOMEBREW_MODE_EXPLANATION}`,
      fixActionId: SWITCH_HOMEBREW_FIX_ID,
    });
  } else {
    checks.push(
      snapshot.hbmenuPresent
        ? {
            id: "switch_hbmenu",
            title: "Homebrew menu files",
            status: "ok",
            explanation: `hbmenu.nro is in the SD card root. ${HOMEBREW_MODE_EXPLANATION}`,
          }
        : {
            id: "switch_hbmenu",
            title: "Homebrew menu files",
            status: "fail",
            explanation: `hbmenu.nro is missing from the SD card root. ${HOMEBREW_MODE_EXPLANATION}`,
            fixActionId: SWITCH_HOMEBREW_FIX_ID,
          },
    );
    const takeover = hasTitleTakeoverKey(snapshot.overrideConfig);
    checks.push(
      takeover
        ? {
            id: "switch_takeover_key",
            title: "Title takeover key",
            status: "ok",
            explanation: "The title takeover key is R in atmosphere/config/override_config.ini. Hold R while launching a game to open the homebrew menu in full-memory mode.",
          }
        : {
            id: "switch_takeover_key",
            title: "Title takeover key",
            status: "fail",
            explanation: `The title takeover key is missing or not R in atmosphere/config/override_config.ini. ${HOMEBREW_MODE_EXPLANATION}`,
            fixActionId: SWITCH_HOMEBREW_FIX_ID,
          },
    );
  }

  if (snapshot.update === undefined) {
    checks.push({
      id: "switch_atmosphere_current",
      title: "Atmosphere version current",
      status: "warn",
      explanation: snapshot.updateError ?? "Could not check the latest Atmosphere release on GitHub. Check the internet connection and try again.",
    });
  } else {
    const update = snapshot.update;
    const installed = update.installed.atmosphereVersion ?? probe.atmosphereVersion;
    if (update.updates.atmosphere === "available" && update.atmosphere !== undefined) {
      const patch = update.patchWarning === undefined ? "" : ` ${update.patchWarning}`;
      checks.push({
        id: "switch_atmosphere_current",
        title: "Atmosphere version current",
        status: "warn",
        explanation: `Atmosphere ${update.atmosphere.version} is available${installed === undefined ? "" : `; this Switch has ${installed}`}.${patch}`,
      });
    } else if (update.updates.atmosphere === "current") {
      checks.push({
        id: "switch_atmosphere_current",
        title: "Atmosphere version current",
        status: "ok",
        explanation: `Atmosphere ${installed ?? update.atmosphere?.version ?? ""} is current.`,
      });
    } else {
      const errors = update.errors.length > 0 ? ` ${update.errors.join(" ")}` : "";
      checks.push({
        id: "switch_atmosphere_current",
        title: "Atmosphere version current",
        status: "warn",
        explanation: `The installed Atmosphere version is unknown. Start ftpd so Ghosthands can read /atmosphere/version.txt.${errors}`,
      });
    }
  }
  return checks;
}

export interface SwitchDoctorBackend {
  doctorChecks(host: string): Promise<readonly DoctorCheck[]>;
  doctorRunCheck(host: string, checkId: string): Promise<DoctorCheck>;
  doctorFix(host: string, fixId: string): Promise<DoctorFixOutcome>;
}

/** DeviceDriver-facing doctor adapter for the Switch service and one console address. */
export class SwitchDoctor implements DeviceDoctor {
  readonly kind = "switch" as const;

  constructor(
    private readonly backend: SwitchDoctorBackend,
    private readonly fallbackHost: string,
  ) {}

  checks(target: DoctorTarget): Promise<readonly DoctorCheck[]> {
    return this.backend.doctorChecks(target.id === "" ? this.fallbackHost : target.id);
  }

  runCheck(target: DoctorTarget, checkId: string): Promise<DoctorCheck> {
    return this.backend.doctorRunCheck(target.id === "" ? this.fallbackHost : target.id, checkId);
  }

  applyFix(target: DoctorTarget, fixActionId: string): Promise<DoctorFixOutcome> {
    return this.backend.doctorFix(target.id === "" ? this.fallbackHost : target.id, fixActionId);
  }
}
