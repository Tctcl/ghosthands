import { describe, expect, it } from "vitest";
import type { Device, DoctorCheck } from "../../../shared/devices.js";
import type { SdcardFolderInfo } from "../../../shared/rescue.js";
import type { SwitchCapabilities } from "../../../shared/switch.js";
import {
  androidFacts,
  androidReachable,
  androidScreenAvailable,
  chooseInitialSection,
  doctorCheckAction,
  doctorCounts,
  deviceStatusLabel,
  isSwitchDeviceKey,
  joinRemotePath,
  parentRemotePath,
  photoFolderNames,
  relativeInsideFolder,
  switchFacts,
  switchHasScreen,
  switchReachable,
} from "./model";

const ANDROID: Device = {
  serial: "PIXEL7PRO",
  state: "device",
  model: "Pixel_7_Pro",
  product: "cheetah",
  device: "cheetah",
};

function check(id: string, status: DoctorCheck["status"], fixActionId?: string): DoctorCheck {
  return {
    id,
    title: id,
    status,
    explanation: `${id} explanation`,
    ...(fixActionId === undefined ? {} : { fixActionId }),
  };
}

function capabilities(overrides: Partial<SwitchCapabilities["probe"]>): SwitchCapabilities {
  return { ip: "192.168.1.50", probe: overrides, actions: [], warning: "" };
}

describe("chooseInitialSection", () => {
  it("opens a reachable device with a screen in Overview", () => {
    expect(chooseInitialSection({ reachable: true, hasScreen: true })).toBe("overview");
  });

  it("keeps a requested section for a reachable device with a screen", () => {
    expect(chooseInitialSection({ reachable: true, hasScreen: true, requested: "doctor" })).toBe("doctor");
  });

  it("opens Rescue when the device is unreachable, even if another section was requested", () => {
    expect(chooseInitialSection({ reachable: false, hasScreen: false, requested: "files" })).toBe("rescue");
    expect(chooseInitialSection({ reachable: false, hasScreen: true })).toBe("rescue");
  });

  it("opens Rescue when the device has no usable screen", () => {
    expect(chooseInitialSection({ reachable: true, hasScreen: false, requested: "overview" })).toBe("rescue");
  });
});

describe("isSwitchDeviceKey", () => {
  it("treats a bare IPv4 address as a Switch", () => {
    expect(isSwitchDeviceKey("192.168.1.50")).toBe(true);
    expect(isSwitchDeviceKey(" 10.0.0.5 ")).toBe(true);
  });

  it("treats adb serials as Android devices", () => {
    expect(isSwitchDeviceKey("PIXEL7PRO")).toBe(false);
    expect(isSwitchDeviceKey("192.168.1.20:5555")).toBe(false);
    expect(isSwitchDeviceKey("emulator-5554")).toBe(false);
    expect(isSwitchDeviceKey("adb-123._adb-tls-connect._tcp")).toBe(false);
  });
});

describe("Android and Switch reachability", () => {
  it("counts only a ready adb device as reachable with a screen", () => {
    expect(androidReachable(ANDROID)).toBe(true);
    expect(androidScreenAvailable(ANDROID)).toBe(true);
    expect(androidReachable({ serial: "X", state: "unauthorized" })).toBe(false);
    expect(androidReachable(undefined)).toBe(false);
  });

  it("needs sys-botbase or SysDVR for a Switch screen", () => {
    expect(switchHasScreen(capabilities({ sysBotbaseVersion: "2.1.0" }))).toBe(true);
    expect(switchHasScreen(capabilities({ sysDvrModes: ["tcp-bridge"] }))).toBe(true);
    expect(switchHasScreen(capabilities({ ftpd: true }))).toBe(false);
    expect(switchHasScreen(undefined)).toBe(false);
  });

  it("treats a Switch with ftpd or Atmosphere as reachable even without a screen", () => {
    expect(switchReachable(capabilities({ ftpd: true }))).toBe(true);
    expect(switchReachable(capabilities({ atmosphereVersion: "1.7.1" }))).toBe(true);
    expect(switchReachable(capabilities({}))).toBe(false);
    expect(switchReachable(undefined)).toBe(false);
  });

  it("describes device status in plain words", () => {
    expect(deviceStatusLabel(ANDROID)).toBe("Connected by USB");
    expect(deviceStatusLabel({ serial: "X", state: "unauthorized" })).toBe("Unauthorized");
    expect(deviceStatusLabel({ serial: "X", state: "offline" })).toBe("Offline");
    expect(deviceStatusLabel(undefined)).toBe("Not connected");
  });
});

describe("doctor helpers", () => {
  const checks = [
    check("usb", "ok"),
    check("awake", "warn", "android_stay_awake"),
    check("animations", "warn"),
    check("wifi", "fail", "android_wifi_adb"),
    check("camera", "fail"),
  ];

  it("counts ok, warnings, failures and fixable checks", () => {
    expect(doctorCounts(checks)).toEqual({ ok: 1, warn: 2, fail: 2, flagged: 4, fixable: 2 });
  });

  it("offers Fix only when a fix action exists and Check again otherwise", () => {
    expect(doctorCheckAction(checks[0] as DoctorCheck)).toBeUndefined();
    expect(doctorCheckAction(checks[1] as DoctorCheck)).toBe("fix");
    expect(doctorCheckAction(checks[2] as DoctorCheck)).toBe("check_again");
    expect(doctorCheckAction(checks[4] as DoctorCheck)).toBe("check_again");
  });
});

describe("device facts", () => {
  it("lists Android facts without overflowing values", () => {
    const facts = androidFacts(ANDROID, {
      serial: "PIXEL7PRO",
      state: "device",
      connected: true,
      transport: "usb",
      screen: { wakefulness: "Awake", locked: false },
      battery: { level: 84, temperatureCelsius: 31.5, charging: true },
    });
    expect(facts.find((fact) => fact.label === "Model")?.value).toBe("Pixel 7 Pro");
    expect(facts.find((fact) => fact.label === "Battery")?.value).toBe("84%, charging");
    expect(facts.find((fact) => fact.label === "Battery temperature")?.value).toBe("31.5 °C");
    expect(facts.find((fact) => fact.label === "Lock screen")?.value).toBe("Not showing");
  });

  it("lists Switch module versions and missing modules", () => {
    const facts = switchFacts(
      "192.168.1.50",
      capabilities({ atmosphereVersion: "1.7.1", sysDvrModes: ["tcp-bridge", "rtsp"], ftpd: true }),
    );
    expect(facts.find((fact) => fact.label === "Atmosphere")?.value).toBe("1.7.1");
    expect(facts.find((fact) => fact.label === "SysDVR")?.value).toBe("tcp-bridge and rtsp");
    expect(facts.find((fact) => fact.label === "sys-botbase")?.value).toBe("Not detected");
    expect(facts.find((fact) => fact.label === "FTP")?.value).toBe("ftpd reachable");
  });
});

describe("photoFolderNames", () => {
  const folders: SdcardFolderInfo[] = [
    { name: "DCIM", path: "/sdcard/DCIM", label: "DCIM" },
    { name: "Pictures", path: "/sdcard/Pictures", label: "Pictures" },
    { name: "Android", path: "/sdcard/Android", label: "Android" },
    { name: "Movies", path: "/sdcard/Movies", label: "Movies" },
  ];

  it("picks the folders that usually hold photos and videos", () => {
    expect(photoFolderNames(folders)).toEqual(["DCIM", "Pictures", "Movies"]);
  });

  it("returns nothing when no folder looks like media", () => {
    expect(photoFolderNames([folders[2] as SdcardFolderInfo])).toEqual([]);
  });
});

describe("remote paths", () => {
  it("joins names under / and under a folder", () => {
    expect(joinRemotePath("/", "switch")).toBe("/switch");
    expect(joinRemotePath("/Nintendo/Album/", "shot.jpg")).toBe("/Nintendo/Album/shot.jpg");
  });

  it("walks up to the root without leaving it", () => {
    expect(parentRemotePath("/Nintendo/Album")).toBe("/Nintendo");
    expect(parentRemotePath("/switch")).toBe("/");
    expect(parentRemotePath("/")).toBe("/");
  });
});

describe("relativeInsideFolder", () => {
  it("returns the relative path of a picked file inside the chosen folder", () => {
    expect(relativeInsideFolder("C:\\sd", "C:\\sd\\sigpatches\\pkg.zip")).toBe("sigpatches/pkg.zip");
    expect(relativeInsideFolder("/home/luke/sd", "/home/luke/sd/pkg.zip")).toBe("pkg.zip");
  });

  it("returns undefined for a file outside the folder or the folder itself", () => {
    expect(relativeInsideFolder("C:\\sd", "C:\\other\\pkg.zip")).toBeUndefined();
    expect(relativeInsideFolder("C:\\sd", "C:\\sd")).toBeUndefined();
    expect(relativeInsideFolder("", "C:\\sd\\pkg.zip")).toBeUndefined();
  });
});
