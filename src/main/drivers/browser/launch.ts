import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import type { DownloadPlaces } from "./downloads.js";
import { Gate, type TestAllowance } from "./gate.js";
import type { BrowserKind } from "../../../shared/extension-protocol.js";
import type { CursorLook } from "../../../shared/cursors.js";
import type { Point, Size } from "../../../shared/geometry.js";
import type { Session } from "../contract.js";
import { CdpPipe, type Cdp } from "./pipe.js";

/** Where a browser gets its profile and page from. */
export type BrowserStart = { readonly saved: string } | { readonly own: BrowserKind; /** One the user handed over, instead of a new tab. */ readonly handed: boolean };

/** A tab in the user's own browser. They look at it there, so its cursor is drawn there too. */
export interface OwnView {
  readonly kind: BrowserKind;
  size(): Size;
  visible(): boolean;
  show(): Promise<void>;
  cursor(at: Point | undefined, label: string, slot: number, look?: CursorLook): void;
  onUser(listener: () => void): void;
}

export interface RunningBrowser {
  readonly cdp: Cdp;
  readonly gate: Pick<Gate, "allow" | "failures" | "problemSince">;
  readonly thisComputer: boolean;
  /** Set for a tab in the user's own browser, which looks and saves files as the user set it up. */
  readonly own?: OwnView;
  /** Set when this browser isn't used over the DevTools protocol. */
  readonly session?: (end: () => Promise<void>) => Session;
  /** Without it downloads are blocked. */
  readonly downloads?: DownloadPlaces;
  close(): Promise<void>;
  /** For quitting: ends it without waiting. */
  kill(): void;
}

export interface BrowserPlaces {
  readonly platform: NodeJS.Platform;
  /** GHOSTHANDS_BROWSER_PATH */
  readonly chosen: string | undefined;
  /** Windows' program folders and the user's app data folder. */
  readonly programFolders: readonly string[];
}

/** An installed Chrome, Edge or Chromium, in that order. */
export function findBrowser(places: BrowserPlaces, exists: (path: string) => boolean = existsSync): string | undefined {
  if (places.chosen !== undefined) return exists(places.chosen) ? places.chosen : undefined;
  return candidates(places).find(exists);
}

function candidates({ platform, programFolders }: BrowserPlaces): string[] {
  if (platform === "win32") {
    return ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe", "Chromium/Application/chrome.exe"].flatMap((file) =>
      programFolders.map((folder) => join(folder, file)),
    );
  }
  if (platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Chromium"].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
  }
  return ["google-chrome-stable", "google-chrome", "microsoft-edge-stable", "microsoft-edge", "chromium", "chromium-browser"].flatMap((name) =>
    ["/usr/bin", "/usr/local/bin", "/snap/bin"].map((folder) => `${folder}/${name}`),
  );
}

export const VIEW = { width: 1280, height: 800 } as const;

/** Web security, the sandbox and CSP stay as the browser ships them. */
export function browserArgs(profile: string, gatePort: number, userAgent?: string): string[] {
  return [
    ...(userAgent === undefined ? [] : [`--user-agent=${userAgent}`]),
    // Only the process that started the browser can use the pipe. A port would let any local program in.
    "--remote-debugging-pipe",
    `--user-data-dir=${profile}`,
    // The page is watched in Ghosthands, so there is no second window.
    "--headless=new",
    `--window-size=${VIEW.width},${VIEW.height}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-sync",
    "--mute-audio",
    // Everything goes through the gate, also what browsers usually send to this computer directly.
    `--proxy-server=socks5://127.0.0.1:${gatePort}`,
    "--proxy-bypass-list=<-loopback>",
    // The browser looks up nothing itself, so what would go around the gate has nowhere to go.
    "--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1",
    // Calls between browsers would go around the gate. Edge ignores this.
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "about:blank",
  ];
}

/**
 * What the browser would say with a window of its own. Without one it calls itself "HeadlessChrome", and some websites
 * then show an error instead of the page. The user watches it in Ghosthands, so the name of the real browser is right.
 */
export function plainUserAgent({ product, userAgent }: { readonly product: string; readonly userAgent: string }): string {
  const major = /\/(\d+)/.exec(product)?.[1];
  const plain = userAgent.replaceAll("Headless", "");
  // The browser was updated since its name was kept.
  return major === undefined ? plain : plain.replace(/\b(Chrome|Edg)\/\d+/g, `$1/${major}`);
}
/** By the path of the browser. Known after its first start. */
const userAgents = new Map<string, string>();

const START_MS = 20_000;
const STOP_MS = 4_000;

function removeProfile(profile: string): Promise<void> {
  // The browser's helpers hold files for a moment after it ended.
  return rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
}

/** Profiles that a crash left behind. Only for the first start, when no browser of this folder runs. */
export async function removeOldProfiles(folder: string): Promise<void> {
  if (!existsSync(folder)) return;
  await Promise.all(readdirSync(folder).filter((name) => name.startsWith("profile-")).map((name) => removeProfile(join(folder, name))));
}

/** Starts a browser with an empty profile of its own, which is deleted when it closes, or with the one in `kept`, which stays. */
export async function launchBrowser(path: string, profiles: string, allowance: TestAllowance = {}, kept?: string, downloadsTo?: string, again = false, startMs?: number): Promise<RunningBrowser> {
  mkdirSync(kept ?? profiles, { recursive: true });
  const profile = kept ?? mkdtempSync(join(profiles, "profile-"));
  // Next to the profile, so what a crash leaves there is removed with the old profiles.
  const arriving = downloadsTo === undefined ? undefined : mkdtempSync(join((mkdirSync(profiles, { recursive: true }), profiles), "profile-files-"));
  const gate = await Gate.open(allowance);
  const child = spawn(path, browserArgs(profile, gate.port, userAgents.get(path)), { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  const cdp =
    startMs === undefined
      ? new CdpPipe(child.stdio[3] as Writable, child.stdio[4] as Readable)
      : new CdpPipe(child.stdio[3] as Writable, child.stdio[4] as Readable, startMs);
  const gone = exited.then(async () => {
    cdp.end();
    gate.close();
    if (kept === undefined) await removeProfile(profile);
    if (arriving !== undefined) await removeProfile(arriving);
  });
  const within = (ms: number): Promise<unknown> => new Promise((resolve) => void setTimeout(resolve, ms).unref());
  const browser: RunningBrowser = {
    cdp,
    gate,
    thisComputer: allowance.thisComputer === true,
    ...(arriving === undefined || downloadsTo === undefined ? {} : { downloads: { arriving, folder: downloadsTo } }),
    kill: () => {
      // Ended the hard way, the browser loses the last sign-ins. It also quits by itself once the pipe is gone.
      if (kept === undefined) child.kill();
      else void cdp.send("Browser.close").catch(() => undefined);
    },
    close: async () => {
      void cdp.send("Browser.close").catch(() => undefined);
      await Promise.race([exited, within(STOP_MS)]);
      child.kill();
      await Promise.race([gone, within(STOP_MS)]);
    },
  };
  const started = await Promise.race([
    cdp.send<{ readonly product: string; readonly userAgent: string }>("Browser.getVersion").catch(() => undefined),
    within(startMs ?? START_MS).then(() => undefined),
  ]);
  if (started !== undefined) {
    const wanted = plainUserAgent(started);
    if (wanted === started.userAgent || again) return browser;
    // Only the browser knows its name, and it takes another one only at its start. So the first one starts twice.
    userAgents.set(path, wanted);
    await browser.close();
    return launchBrowser(path, profiles, allowance, kept, downloadsTo, true, startMs);
  }
  await browser.close();
  throw new Error("The browser didn't start. Update Chrome or Edge, or set GHOSTHANDS_BROWSER_PATH to another one.");
}
