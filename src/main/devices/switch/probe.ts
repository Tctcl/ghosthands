import {
  SWITCH_ONLINE_BAN_WARNING,
  SWITCH_PORTS,
  switchIpSchema,
  type SwitchCapabilities,
  type SwitchCapabilityAction,
  type SwitchDvrMode,
} from "../../../shared/switch.js";
import { FtpClient } from "./ftp.js";
import { SysBotbaseClient } from "./sys-botbase.js";
import { checkSysDvrHello, rtspUrl } from "./sysdvr.js";
import { openNodeSocket, type ByteSocket, type SocketOpener } from "./tcp.js";

/** Detects the Switch modules and turns them into the typed "What this Switch can do" list. */

export interface SwitchProbeSnapshot {
  readonly ip: string;
  readonly sysBotbaseVersion?: string;
  readonly sysDvrModes?: readonly SwitchDvrMode[];
  readonly ftpd?: boolean;
  readonly atmosphereVersion?: string;
}

export function parseAtmosphereVersion(text: string): string | undefined {
  const first = text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(first);
  return match?.[1];
}

function action(
  id: SwitchCapabilityAction["id"],
  label: string,
  available: boolean,
  reason: string,
): SwitchCapabilityAction {
  return available ? { id, label, available: true } : { id, label, available: false, reason };
}

/** Pure builder from one probe snapshot to the capabilities shown in the app. */
export function buildSwitchCapabilities(snapshot: SwitchProbeSnapshot): SwitchCapabilities {
  const sysbot = snapshot.sysBotbaseVersion !== undefined;
  const dvrModes = snapshot.sysDvrModes ?? [];
  const dvr = dvrModes.length > 0;
  const ftpd = snapshot.ftpd === true;
  const actions: SwitchCapabilityAction[] = [
    action(
      "screenshot",
      "Take screenshots with pixelPeek",
      sysbot,
      "Install sys-botbase on the Switch (TCP port 6000), then try again.",
    ),
    action(
      "input",
      "Tap, press buttons, move sticks and touch",
      sysbot,
      "Install sys-botbase on the Switch (TCP port 6000), then try again.",
    ),
    action(
      "video",
      "Stream the screen with SysDVR",
      dvr,
      "Install SysDVR and start TCP bridge mode or RTSP mode, then try again.",
    ),
    action(
      "audio",
      "Stream game audio with SysDVR",
      dvr,
      "Install SysDVR and start TCP bridge mode or RTSP mode, then try again.",
    ),
    action(
      "files",
      "Browse the SD card over FTP",
      ftpd,
      "Install ftpd on the Switch and start it on port 5000, then try again.",
    ),
    action(
      "save_backup",
      "Back up save folders to the PC",
      ftpd,
      "Install ftpd on the Switch and start it on port 5000, then try again.",
    ),
    action(
      "save_restore",
      "Restore save folders from the PC",
      ftpd,
      "Install ftpd on the Switch and start it on port 5000, then try again.",
    ),
    action(
      "install_homebrew",
      "Install homebrew (.nro) into /switch/",
      ftpd,
      "Install ftpd on the Switch and start it on port 5000, then try again.",
    ),
    action(
      "pull_album",
      "Copy screenshots and videos from /Nintendo/Album",
      ftpd,
      "Install ftpd on the Switch and start it on port 5000, then try again.",
    ),
    action("atmosphere_update", "Install or update Atmosphere from GitHub releases", true, ""),
    action("hekate_update", "Install or update Hekate from GitHub releases", true, ""),
  ];
  const probe = {
    ...(snapshot.sysBotbaseVersion === undefined ? {} : { sysBotbaseVersion: snapshot.sysBotbaseVersion }),
    ...(dvrModes.length === 0 ? {} : { sysDvrModes: [...dvrModes] }),
    ...(snapshot.ftpd === true ? { ftpd: true } : {}),
    ...(snapshot.atmosphereVersion === undefined ? {} : { atmosphereVersion: snapshot.atmosphereVersion }),
  };
  return {
    ip: snapshot.ip,
    probe,
    actions,
    warning: SWITCH_ONLINE_BAN_WARNING,
  };
}

async function probeSysDvrBridge(host: string, port: number, timeoutMs: number, open: SocketOpener): Promise<boolean> {
  let socket: ByteSocket;
  try {
    socket = await open({ host, port, timeoutMs, label: "SysDVR" });
  } catch {
    return false;
  }
  try {
    const hello = await socket.readExact(10, timeoutMs);
    return checkSysDvrHello(hello);
  } catch {
    return false;
  } finally {
    socket.close();
  }
}

async function probeSysDvrRtsp(host: string, port: number, timeoutMs: number, open: SocketOpener): Promise<boolean> {
  let socket: ByteSocket;
  try {
    socket = await open({ host, port, timeoutMs, label: "SysDVR RTSP" });
  } catch {
    return false;
  }
  try {
    const request = `OPTIONS ${rtspUrl(host, port)} RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: Ghosthands\r\n\r\n`;
    await socket.write(Buffer.from(request, "ascii"), timeoutMs);
    const line = await socket.readLine(512, timeoutMs);
    return line.startsWith("RTSP/");
  } catch {
    return false;
  } finally {
    socket.close();
  }
}

export interface SwitchProbeOptions {
  readonly host: string;
  readonly timeoutMs?: number;
  readonly open?: SocketOpener;
}

export async function probeSwitch(options: SwitchProbeOptions): Promise<SwitchCapabilities> {
  const host = switchIpSchema.parse(options.host);
  const timeoutMs = options.timeoutMs ?? 2_500;
  const open = options.open ?? openNodeSocket;
  let sysBotbaseVersion: string | undefined;
  try {
    sysBotbaseVersion = await new SysBotbaseClient({ host, timeoutMs, open }).getVersion();
  } catch {
    sysBotbaseVersion = undefined;
  }
  const modes: SwitchDvrMode[] = [];
  if (await probeSysDvrBridge(host, SWITCH_PORTS.sysDvrVideo, timeoutMs, open)) modes.push("tcp-bridge");
  if (await probeSysDvrRtsp(host, SWITCH_PORTS.sysDvrRtsp, timeoutMs, open)) modes.push("rtsp");
  let ftpd = false;
  let atmosphereVersion: string | undefined;
  const ftp = new FtpClient({ host, timeoutMs, open });
  try {
    await ftp.connect();
    ftpd = true;
    const text = await ftp.getTextFile("/atmosphere/version.txt");
    if (text !== undefined) atmosphereVersion = parseAtmosphereVersion(text);
  } catch {
    ftpd = false;
  } finally {
    await ftp.close().catch(() => undefined);
  }
  return buildSwitchCapabilities({
    ip: host,
    ...(sysBotbaseVersion === undefined ? {} : { sysBotbaseVersion }),
    ...(modes.length === 0 ? {} : { sysDvrModes: modes }),
    ftpd,
    ...(atmosphereVersion === undefined ? {} : { atmosphereVersion }),
  });
}
