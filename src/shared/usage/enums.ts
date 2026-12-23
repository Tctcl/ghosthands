/**
 * Fixed values of the usage report format. Nothing in the format is free text:
 * every value comes from one of these lists, a range, a bounded integer or a
 * strict pattern in report.ts.
 */

export const USAGE_LEVELS = ["all", "basics", "none"] as const;
export type UsageLevel = (typeof USAGE_LEVELS)[number];

export const USAGE_CATEGORIES = ["basics", "phones", "problems", "features", "agents", "timeline"] as const;
export type UsageCategory = (typeof USAGE_CATEGORIES)[number];

export const USAGE_CATEGORY_LABELS: Record<UsageCategory, string> = {
  basics: "Basics",
  phones: "Phones",
  problems: "Problems",
  features: "Features and speed",
  agents: "Agents",
  timeline: "Step by step",
};

export const USAGE_CATEGORY_DESCRIPTIONS: Record<UsageCategory, string> = {
  basics: "App version, Windows or Linux, language and roughly how long the app was open.",
  phones: "Phone model, Android version, USB or Wi-Fi, and what worked on it.",
  problems: "What failed and why, from a fixed list, and how far setup got.",
  features: "Which features were opened, worked or failed, and how fast the picture was.",
  agents: "Which agent programs connected, and which kinds of action worked or failed.",
  timeline: "What was opened and pressed in Ghosthands, in order, with seconds since the app opened.",
};

export const USAGE_LEVEL_LABELS: Record<UsageLevel, string> = {
  all: "Share everything",
  basics: "Share the basics",
  none: "Share nothing",
};

export const USAGE_LEVEL_DESCRIPTIONS: Record<UsageLevel, string> = {
  all: "All six groups, including what you did in Ghosthands step by step.",
  basics: "Basics, phones and problems.",
  none: "Nothing is sent.",
};

/** Categories a level turns on. Users can still switch single categories after picking a level. */
export function categoriesForLevel(level: UsageLevel): readonly UsageCategory[] {
  switch (level) {
    case "all":
      return USAGE_CATEGORIES;
    case "basics":
      return ["basics", "phones", "problems"];
    case "none":
      return [];
  }
}

export const SEND_INTERVALS = ["5min", "hourly", "on-close"] as const;
export type SendInterval = (typeof SEND_INTERVALS)[number];
export const DEFAULT_SEND_INTERVAL: SendInterval = "5min";

export const SEND_INTERVAL_LABELS: Record<SendInterval, string> = {
  "5min": "Every 5 minutes",
  hourly: "Once an hour",
  "on-close": "When I close the app",
};

export const APP_LANGUAGES = [
  "en",
  "de",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "ru",
  "tr",
  "uk",
  "zh",
  "other",
] as const;

export const OPERATING_SYSTEMS = ["windows-10", "windows-11", "linux"] as const;
export const INSTALL_TYPES = ["installer", "zip", "appimage", "deb", "rpm", "dev"] as const;
export const CONNECTION_TYPES = ["usb", "wifi", "emulator"] as const;

export const TIME_SINCE_INSTALL_RANGES = ["first-day", "first-week", "2-4-weeks", "5-12-weeks", "longer"] as const;
export const RUN_LENGTH_RANGES = ["lt-1m", "1-5m", "5-15m", "15-60m", "1-4h", "gt-4h"] as const;
export const PHONES_AT_ONCE_RANGES = ["0", "1", "2-3", "4-9", "10-plus"] as const;
export const SETUP_TIME_RANGES = ["lt-1m", "1-5m", "5-15m", "gt-15m"] as const;
export const FIRST_PICTURE_RANGES = ["lt-5s", "5-15s", "15-60s", "1-5m", "gt-5m"] as const;
export const SMOOTHNESS_RANGES = ["lt-10fps", "10-19fps", "20-29fps", "30-59fps", "60-plus"] as const;
export const RECONNECT_RANGES = ["0", "1-2", "3-5", "6-plus"] as const;
export const COUNT_RANGES = ["0", "1-5", "6-20", "21-100", "gt-100"] as const;
export const NONZERO_COUNT_RANGES = ["1", "2-5", "6-20", "21-100", "gt-100"] as const;

export const PHONE_CAPABILITIES = [
  "screen",
  "files",
  "camera",
  "dual-camera",
  "virtual-camera",
  "extra-screen",
  "sound",
] as const;
export const CAPABILITY_STATUSES = ["not-tried", "worked", "failed"] as const;

export const FAILURE_CODES = [
  "adb-missing",
  "phone-unauthorized",
  "phone-offline",
  "pairing-failed",
  "connect-failed",
  "screen-server-failed",
  "no-picture",
  "video-decoder-failed",
  "camera-refused",
  "camera-failed",
  "virtual-camera-failed",
  "sound-failed",
  "file-failed",
  "action-failed",
  "permission-denied",
  "timeout",
  "update-failed",
  "other",
] as const;

export const FAILURE_AREAS = ["connect", "screen", "files", "camera", "audio", "agents", "macros", "rescue", "update", "other"] as const;
export const CRASH_PLACES = ["startup", "main-window", "connect", "screen", "files", "camera", "audio", "agents", "macros", "rescue", "update", "other"] as const;
export const SETUP_STEPS = [
  "welcome",
  "adb",
  "phone",
  "media",
  "agents",
  "done",
  "skipped",
] as const;
export const ADB_SOURCES = ["adb-path-setting", "system-path", "android-sdk", "downloaded", "missing"] as const;
export const UPDATE_RESULTS = ["installed", "up-to-date", "failed", "unknown"] as const;

export const FEATURES = [
  "camera",
  "virtual-camera",
  "phone-mic",
  "phone-speaker",
  "agents",
  "macros",
  "script-api",
  "games",
  "grid",
  "rescue",
  "file-copy",
  "extra-screens",
] as const;

export const AGENT_PROGRAMS = ["claude-code", "opencode", "codex", "gemini", "cursor", "other"] as const;

export const TIMELINE_PAGES = ["canvas", "device", "audio", "macros", "settings", "setup"] as const;
export const TIMELINE_CONTROLS = [
  "screen-start",
  "screen-stop",
  "camera-start",
  "camera-stop",
  "virtual-camera-add",
  "sound-start",
  "sound-stop",
  "pause-all",
  "resume-all",
  "connect-open",
  "macro-run",
  "macro-stop",
  "file-copy",
  "grid-open",
  "extra-screen-start",
  "rescue-open",
  "games-open",
  "report-problem",
  "theme",
  "update-check",
  "update-restart",
] as const;
export const PERMISSION_ANSWERS = ["allowed", "denied", "unanswered"] as const;
export const ACTION_OUTCOMES = ["worked", "failed"] as const;
