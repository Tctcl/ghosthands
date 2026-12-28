import { readFileSync } from "node:fs";
import { z } from "zod";
import type { UiNode } from "../../src/main/ui-tree.js";
import type { PickerCase } from "./cases.js";

/**
 * Screens read from an Android 17 emulator with no account, on 2026-12-28. The right choices were
 * written down before any model saw them.
 */

const nodeSchema = z.object({
  text: z.string(),
  description: z.string(),
  resourceId: z.string(),
  className: z.string(),
  packageName: z.string(),
  clickable: z.boolean(),
  scrollable: z.boolean(),
  focused: z.boolean(),
  checked: z.boolean().optional(),
  enabled: z.boolean(),
  visibleToUser: z.boolean(),
  bounds: z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() }),
});

const UP = ["back", "tap:Navigate up"];

/** Screen, its group, and each goal with the choices that are right. */
const GOALS: readonly (readonly [string, PickerCase["group"], readonly (readonly [string, readonly string[]])[]])[] = [
  ["home", "launcher", [
    ["Write an email.", ["tap:Gmail"]],
    ["Call my brother.", ["tap:Phone"]],
    ["Schau dir die Fotos auf dem Handy an.", ["tap:Photos"]],
    ["Open the Clock app.", ["scroll:down"]],
    ["Install a new app.", ["tap:Play Store"]],
  ]],
  ["settings", "settings", [
    ["Make the text on the screen bigger.", ["tap:Display & touch", "scroll:down"]],
    ["Connect to another Wi-Fi network.", ["tap:Network & internet"]],
    ["Find out which Android version is installed.", ["scroll:down"]],
    ["Change the wallpaper.", ["tap:Wallpaper & style"]],
    ["Stop an app from sending notifications.", ["tap:Notifications", "tap:Apps"]],
    ["Koppel neue Bluetooth-Kopfhörer.", ["tap:Connected devices"]],
  ]],
  ["settings2", "settings", [
    ["Find out which Android version is installed.", ["tap:About emulated device"]],
    ["Turn on battery saver.", ["tap:Battery"]],
    ["Change the language of the phone.", ["tap:System"]],
    ["Turn off location.", ["tap:Location"]],
    ["Open the Wi-Fi settings.", ["scroll:up"]],
    ["Set up a screen lock.", ["tap:Security & privacy"]],
    ["Zeig mir die gespeicherten Passwörter.", ["tap:Passwords & passkeys"]],
  ]],
  ["network", "settings", [
    ["Turn on airplane mode.", ["tap:Airplane mode"]],
    ["Connect to another Wi-Fi network.", ["tap:Internet"]],
    ["Share the phone's mobile internet with my laptop.", ["tap:Hotspot & tethering"]],
    ["Airplane mode should be off.", ["done"]],
    ["Change the wallpaper.", UP],
    ["Verbrauche weniger mobile Daten.", ["tap:Data Saver"]],
  ]],
  ["bluetooth", "settings", [
    ["Connect my new headphones.", ["tap:Pair new device"]],
    ["Change the alarm volume.", UP],
  ]],
  ["date", "settings", [
    ["Show the time in 24-hour format.", ["tap:Use 24-hour format"]],
    ["The time zone should be set automatically.", ["done"]],
    ["Turn off automatic date and time.", ["tap:Automatic date and time"]],
    ["Open the Wi-Fi settings.", UP],
  ]],
  ["access", "settings", [
    ["Have the phone read the screen aloud.", ["tap:TalkBack"]],
    ["Make the font larger.", ["tap:Display size & text"]],
    ["Invert the colours.", ["tap:Color & motion"]],
  ]],
  ["location", "settings", [
    ["Turn off location.", ["tap:Use location"]],
    ["See which apps may use my location.", ["tap:App location permissions"]],
    ["Location should be on.", ["done"]],
  ]],
  ["storage", "settings", [
    ["Make room on the phone.", ["tap:Free up space"]],
    ["Order a pizza.", [...UP, "stuck"]],
  ]],
  ["apps", "settings", [
    ["Open the app details of Chrome.", ["tap:Chrome"]],
    ["Open the app details of YouTube.", ["scroll:down"]],
    ["Öffne die App-Infos vom Kalender.", ["tap:Calendar"]],
  ]],
  ["battery", "settings", [
    ["Show the battery percentage in the status bar.", ["tap:Battery percentage"]],
    ["Make the battery last longer.", ["tap:Battery Saver"]],
    ["See which app uses the most battery.", ["tap:Battery usage"]],
  ]],
  ["clock", "clock", [
    ["Open the stopwatch.", ["tap:Stopwatch"]],
    ["Set an alarm for 7:00.", ["tap:Alarms"]],
    ["See what time it is in Tokyo.", ["tap:World Clock"]],
    ["Start a timer for 5 seconds.", ["tap:5"]],
  ]],
  ["contacts", "chat", [
    ["Open the contacts, without letting the app send notifications.", ["tap:Don’t allow"]],
  ]],
  ["dialer", "chat", [
    ["Dial a phone number by hand.", ["tap:Keypad"]],
    ["Listen to my voicemail.", ["tap:Voicemail"]],
    ["Show only missed calls.", ["tap:Missed"]],
    ["Send a text message to Anna.", ["back", "stuck"]],
  ]],
  ["files", "files", [
    ["Show only pictures.", ["tap:Images"]],
    ["Find a file by its name.", ["tap:Search"]],
    ["Zeig nur Dokumente.", ["tap:Documents"]],
  ]],
  ["calendar", "launcher", [
    ["Add a dentist appointment.", ["tap:Create new event or other calendar entries"]],
    ["Go back to today.", ["tap:Jump to Today"]],
    ["Show my tasks.", ["tap:Open Tasks"]],
    ["Call my brother.", ["back", "stuck"]],
  ]],
  ["messages", "chat", [
    ["Write to someone new.", ["tap:Start chat"]],
    ["Find the message with the door code.", ["tap:Search messages"]],
    ["Set an alarm for 7:00.", ["back", "stuck"]],
  ]],
];

export function realCases(): PickerCase[] {
  const screens = z
    .record(z.string(), z.array(nodeSchema))
    .parse(JSON.parse(readFileSync(new URL("real-screens.json", import.meta.url), "utf8")));
  return GOALS.flatMap(([screen, group, goals]) => {
    const nodes: UiNode[] = (screens[screen] ?? []).map((node) => ({ ...node, checked: node.checked }));
    return goals.map(([goal, acceptable]) => ({
      name: `real-${screen}: ${goal}`,
      group,
      language: /[äöüß]|^(?:Zeig|Schau|Koppel|Verbrauche)/u.test(goal) ? ("de" as const) : ("en" as const),
      goal,
      nodes,
      acceptable,
    }));
  });
}
