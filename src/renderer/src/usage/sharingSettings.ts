import {
  SEND_INTERVALS,
  SEND_INTERVAL_LABELS,
  USAGE_CATEGORIES,
  USAGE_CATEGORY_DESCRIPTIONS,
  USAGE_CATEGORY_LABELS,
  USAGE_LEVELS,
  USAGE_LEVEL_DESCRIPTIONS,
  USAGE_LEVEL_LABELS,
  isSharingAnything,
  levelForSwitches,
  switchesForLevel,
  type SendInterval,
  type UsageCategory,
  type UsageLevel,
  type UsageSettings,
} from "../../../shared/usage/index.js";

/** Pure helpers for the sharing setup step and the Sharing settings page. Every change answers the question. */

export interface SharingGroup {
  readonly id: UsageCategory;
  readonly label: string;
  readonly description: string;
}

export interface SharingLevelOption {
  readonly level: UsageLevel;
  readonly label: string;
  readonly description: string;
}

export interface SendIntervalOption {
  readonly interval: SendInterval;
  readonly label: string;
}

export const SHARING_GROUPS: readonly SharingGroup[] = USAGE_CATEGORIES.map((id) => ({
  id,
  label: USAGE_CATEGORY_LABELS[id],
  description: USAGE_CATEGORY_DESCRIPTIONS[id],
}));

export const SHARING_LEVELS: readonly SharingLevelOption[] = USAGE_LEVELS.map((level) => ({
  level,
  label: USAGE_LEVEL_LABELS[level],
  description: USAGE_LEVEL_DESCRIPTIONS[level],
}));

export const SHARING_INTERVALS: readonly SendIntervalOption[] = SEND_INTERVALS.map((interval) => ({
  interval,
  label: SEND_INTERVAL_LABELS[interval],
}));

/** The level the switches add up to, or undefined when the user mixed groups by hand. */
export function selectedLevel(settings: UsageSettings): UsageLevel | undefined {
  return levelForSwitches(settings.categories);
}

export function settingsForLevel(settings: UsageSettings, level: UsageLevel): UsageSettings {
  return { ...settings, answered: true, categories: switchesForLevel(level) };
}

export function settingsForGroup(settings: UsageSettings, group: UsageCategory, on: boolean): UsageSettings {
  const categories = { ...settings.categories, [group]: on };
  return { ...settings, answered: true, categories };
}

export function settingsForInterval(settings: UsageSettings, interval: SendInterval): UsageSettings {
  return { ...settings, answered: true, interval };
}

export function canChooseInterval(settings: UsageSettings): boolean {
  return isSharingAnything(settings);
}

export function sharedRunsText(runs: number): string {
  return runs === 1 ? "1 app run" : `${runs} app runs`;
}

export function deleteWarning(runs: number): string {
  return `This deletes ${sharedRunsText(runs)} from the server. It can't be undone.`;
}

/** Plain words for the last send. Invalid or missing times read as nothing sent. */
export function lastSentText(iso: string | undefined, locale?: string): string {
  if (iso === undefined) return "Nothing sent since Ghosthands opened.";
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "Nothing sent since Ghosthands opened.";
  const when = time.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return `Last sent ${when}.`;
}
