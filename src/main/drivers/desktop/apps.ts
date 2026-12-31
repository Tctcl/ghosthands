import type { DesktopWindow } from "./helper.js";

const nameOf = (exe: string): string => (exe.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "");

/** Whoever controls these controls the computer or every account, so no permission opens them. */
const SECRETS = /^(?:1password|bitwarden|keepass|keepassxc|lastpass|dashlane|nordpass|enpass|roboform|proton ?pass|keeper.*|authy.*|winauth)$/;
const SYSTEM = /^(?:consent|credentialuibroker|logonui|lockapp|winlogon|securityhealth.*|taskmgr|regedit|mmc|gpedit|msconfig|useraccountcontrolsettings|systemsettingsadminflows|rundll32|msiexec)$/;
const SHELLS = /^(?:cmd|powershell|powershell_ise|pwsh|windowsterminal|wt|openconsole|conhost|mintty|bash|wsl|wslhost|ubuntu.*|debian|alacritty|wezterm.*|hyper|tabby|putty|kitty|wscript|cscript|mshta)$/;
const BROWSERS = /^(?:chrome|msedge|firefox|chromium|brave|opera|opera_gx|vivaldi|arc|zen|librewolf|waterfox|iexplore|tor|thorium|floorp)$/;

/** Why agents can't use this window, or undefined when they can ask for it. */
export function closedApp(window: Pick<DesktopWindow, "exe" | "elevated" | "pid">, own: { readonly exe: string; readonly pids: ReadonlySet<number> }): string | undefined {
  if (own.pids.has(window.pid) || (window.exe !== "" && window.exe.toLowerCase() === own.exe.toLowerCase())) return "Agents can't use Ghosthands itself.";
  if (window.elevated || window.exe === "") return "This app runs as administrator, so agents can't use it.";
  const name = nameOf(window.exe);
  // Without its own window name, an agent could answer a question of Ghosthands there.
  if (name === "ghosthands") return "Agents can't use Ghosthands itself.";
  if (SECRETS.test(name)) return "Agents can't use password managers.";
  if (SYSTEM.test(name)) return "Agents can't use this part of Windows.";
  if (SHELLS.test(name)) return "Agents can't use terminals through the desktop.";
  if (BROWSERS.test(name)) return "Use browser_open for websites. It asks for each website.";
  return undefined;
}

/** "notepad", as people know it. */
export const appLabel = (exe: string): string => nameOf(exe);

const KEYS = ["Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Space"] as const;

export interface DesktopKey {
  readonly key: string;
  readonly modifiers: readonly ("ctrl" | "alt" | "shift")[];
}

/** "Ctrl+Shift+S". Undefined when it can't be pressed. */
export function parseDesktopKey(raw: string): DesktopKey | { readonly refused: string } | undefined {
  const parts = raw.split("+").map((part) => part.trim());
  const last = parts.pop() ?? "";
  const modifiers = [...new Set(parts.map((part) => part.toLowerCase()).map((part) => (part === "control" ? "ctrl" : part)))];
  if (!modifiers.every((part): part is "ctrl" | "alt" | "shift" => part === "ctrl" || part === "alt" || part === "shift")) return undefined;
  const key = [...KEYS, ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`)].find((name) => name.toLowerCase() === last.toLowerCase()) ?? (/^[a-z0-9]$/i.test(last) ? last.toUpperCase() : undefined);
  if (key === undefined) return undefined;
  const has = (name: "ctrl" | "alt" | "shift"): boolean => modifiers.includes(name);
  if ((has("ctrl") && key === "V") || (has("shift") && key === "Insert")) return { refused: "That would paste the user's clipboard. Use fill with the text." };
  if (has("alt") && ["Tab", "Escape", "Space", "F4"].includes(key)) return { refused: "That leaves or closes the window. Use its buttons." };
  if (has("ctrl") && key === "Escape") return { refused: "That opens the start menu." };
  if (has("ctrl") && has("alt")) return { refused: "Shortcuts with Ctrl and Alt can belong to Windows or to other apps." };
  return { key, modifiers };
}

/** A menu entry or button that pastes, in the languages the other checks know. */
export const pastes = (name: string): boolean => /^(?:paste|einfügen|inhalte einfügen|coller|collage|pegar|pegado)(?![\p{L}])/iu.test(name.replaceAll(/[&\u200B-\u200F]/gu, "").trim());
