import {
  AGENT_PROGRAMS,
  FIRST_PICTURE_RANGES,
  OPERATING_SYSTEMS,
  PHONE_CAPABILITIES,
  RECONNECT_RANGES,
  SETUP_STEPS,
  SETUP_TIME_RANGES,
  USAGE_LEVEL_LABELS,
  USAGE_LEVELS,
  type UsageLevel,
  type UsageTimelineEvent,
} from "../../src/shared/usage/index.js";
import { addDays, dayOf, metricValue, weekStartOfDay, type StatsStore, type StoredEvent, type StoredRun, type UsageTotals } from "./store.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function humanize(value: string): string {
  return value.replaceAll("-", " ");
}

/** Ranges such as "lt-5s", "2-4-weeks" or "6-plus" in words. */
function rangeLabel(range: string): string {
  return range
    .replace(/^lt-/, "under ")
    .replace(/^gt-/, "over ")
    .replace(/-plus$/, " or more")
    .replace(/(\d)-(\d)/, "$1 to $2")
    .replace(/(\d)(m|h|s)$/, (_, digit: string, unit: string) => `${digit} ${unit === "m" ? "min" : unit}`)
    .replaceAll("-", " ");
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function relativeAgo(deltaMs: number): string {
  if (!Number.isFinite(deltaMs) || deltaMs < 60_000) return "just now";
  const minutes = Math.floor(deltaMs / 60_000);
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  const days = Math.floor(hours / 24);
  return `${plural(days, "day")} ago`;
}

function runStatusText(run: StoredRun, nowMs: number): string {
  const ago = relativeAgo(Math.max(0, nowMs - run.lastReceivedAt));
  if (run.status === "open") return `Open, last heard ${ago}`;
  if (run.status === "ended-unclean") return `Stopped without closing, ${ago}`;
  return "Closed";
}

function statusPill(run: StoredRun, nowMs: number): string {
  const className =
    run.status === "open" ? "status-open" : run.status === "ended-unclean" ? "status-unclean" : "status-ended";
  return `<span class="status ${className}">${escapeHtml(runStatusText(run, nowMs))}</span>`;
}

const NAV_ITEMS: readonly { readonly path: string; readonly label: string; readonly key: string }[] = [
  { path: "/", label: "Overview", key: "overview" },
  { path: "/setup", label: "Setup", key: "setup" },
  { path: "/phones", label: "Phones", key: "phones" },
  { path: "/problems", label: "Problems", key: "problems" },
  { path: "/features", label: "Features and agents", key: "features" },
  { path: "/runs", label: "Runs", key: "runs" },
];

function layout(
  title: string,
  active: string,
  body: string,
  demo: boolean,
  options: { readonly script?: boolean } = {},
): string {
  const nav = NAV_ITEMS.map(
    (item) =>
      `<a href="${item.path}"${item.key === active ? ' class="active" aria-current="page"' : ""}>${escapeHtml(item.label)}</a>`,
  ).join("");
  const banner = demo ? '<div class="banner" role="status">Demo data. These runs are made up.</div>' : "";
  const script = options.script === true ? '<script src="/assets/replay.js" defer></script>' : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} · Ghosthands stats</title>
<link rel="stylesheet" href="/assets/dashboard.css">
</head>
<body>
<div class="shell">
<header class="topbar">
<a class="brand" href="/">Ghosthands stats</a>
<nav class="nav" aria-label="Dashboard">${nav}</nav>
</header>
${banner}
<main>
${body}
</main>
</div>
${script}
</body>
</html>`;
}

function basedOn(count: number, note?: string): string {
  return `<p class="based">Based on ${plural(count, "run")}.${note === undefined ? "" : ` ${escapeHtml(note)}`}</p>`;
}

function panel(titleText: string, bodyHtml: string, count?: number, note?: string): string {
  return `<section class="panel"><h2>${escapeHtml(titleText)}</h2>${bodyHtml}${
    count === undefined ? "" : basedOn(count, note)
  }</section>`;
}

function emptyState(text: string): string {
  return `<p class="empty">${escapeHtml(text)}</p>`;
}

function card(label: string, value: string, note?: string): string {
  return `<div class="card"><div class="card-label">${escapeHtml(label)}</div><div class="card-value">${escapeHtml(value)}</div>${
    note === undefined ? "" : `<div class="card-note">${escapeHtml(note)}</div>`
  }</div>`;
}

type Tone = "default" | "secondary" | "danger" | "info";

interface BarRow {
  readonly label: string;
  readonly value: number;
  readonly tone?: Tone;
}

function toneClass(tone: Tone | undefined): string {
  if (tone === "secondary") return " chart-bar-secondary";
  if (tone === "danger") return " chart-bar-danger";
  if (tone === "info") return " chart-bar-info";
  return "";
}

/** Bars as SVG, labels and numbers as text, so the text keeps its size on every screen. */
function barSvg(share: number, tone: Tone | undefined): string {
  const width = Math.max(1, Math.min(100, share * 100)).toFixed(1);
  return `<svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="chart-bar${toneClass(tone)}" width="${width}" height="10"></rect></svg>`;
}

function horizontalBarChart(rows: readonly BarRow[], ariaLabel: string): string {
  if (rows.length === 0) return "";
  const max = Math.max(1, ...rows.map((row) => row.value));
  return `<ul class="bars" aria-label="${escapeHtml(ariaLabel)}">${rows
    .map(
      (row) =>
        `<li><span class="bar-label">${escapeHtml(row.label)}</span>${barSvg(row.value / max, row.tone)}<span class="bar-value">${formatNumber(row.value)}</span></li>`,
    )
    .join("")}</ul>`;
}

function lineChart(points: readonly { readonly label: string; readonly value: number }[], ariaLabel: string): string {
  if (points.length === 0) return "";
  const width = 960;
  const height = 220;
  const left = 42;
  const right = 12;
  const top = 16;
  const bottom = 30;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const max = Math.max(1, ...points.map((point) => point.value));
  const count = points.length;
  const xy = points.map((point, index) => {
    const x = left + (count <= 1 ? plotWidth / 2 : (index / (count - 1)) * plotWidth);
    const y = top + plotHeight - (point.value / max) * plotHeight;
    return { x, y, point };
  });
  const grid: string[] = [];
  for (const fraction of [0, 0.5, 1]) {
    const y = top + plotHeight - fraction * plotHeight;
    const value = Math.round(max * fraction);
    grid.push(
      `<line class="chart-grid" x1="${left}" y1="${y.toFixed(1)}" x2="${width - right}" y2="${y.toFixed(1)}"></line>`,
      `<text x="${left - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end">${formatNumber(value)}</text>`,
    );
  }
  const linePoints = xy.map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(" ");
  const dots = xy
    .map(
      (item) =>
        `<circle class="chart-dot" cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="2.5"><title>${escapeHtml(
          `${item.point.label}: ${item.point.value}`,
        )}</title></circle>`,
    )
    .join("");
  const first = points[0]?.label ?? "";
  const middle = points[Math.floor((count - 1) / 2)]?.label ?? "";
  const last = points[count - 1]?.label ?? "";
  const labels = `<text x="${left}" y="${height - 8}">${escapeHtml(first)}</text><text x="${width / 2}" y="${height - 8}" text-anchor="middle">${escapeHtml(
    middle,
  )}</text><text x="${width - right}" y="${height - 8}" text-anchor="end">${escapeHtml(last)}</text>`;
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">${grid.join(
    "",
  )}<polyline class="chart-line" points="${linePoints}"></polyline>${dots}${labels}</svg>`;
}

function sortedEntries(map: Map<string, number> | undefined): Array<[string, number]> {
  if (map === undefined) return [];
  return [...map.entries()].filter(([, value]) => value > 0).toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

interface PageMeta {
  readonly demo: boolean;
}

export function renderOverviewPage(store: StatsStore, nowMs: number, meta: PageMeta): string {
  const totals: UsageTotals = store.computeTotals(nowMs);
  const today = dayOf(nowMs);
  const week = weekStartOfDay(today);
  const monthStart = `${today.slice(0, 7)}-01`;
  // Each app says when it is opened for the first time in a day, week or month, so this counts people, not runs.
  const activeToday = totals.daily.get(today)?.get("first_open_today") ?? 0;
  const activeWeek = totals.weekly.get(week)?.get("first_open_week") ?? 0;
  let activeMonth = 0;
  for (const [day, metrics] of totals.daily) {
    if (day >= monthStart && day <= today) activeMonth += metrics.get("first_open_month") ?? 0;
  }
  const totalRuns = metricValue(totals, "runs_total");
  const basicsReports = metricValue(totals, "basics_reports");
  const crashedReports = metricValue(totals, "crashed_reports");

  const cardsHtml = `<div class="cards">
${card("Active today", formatNumber(activeToday), "People who share and opened the app")}
${card("Active this week", formatNumber(activeWeek), "Since Monday")}
${card("Active this month", formatNumber(activeMonth), "Since the 1st")}
${card("Runs so far", formatNumber(totalRuns), "One run is one start of the app")}
</div>`;

  const series: Array<{ label: string; value: number }> = [];
  let seriesTotal = 0;
  for (let offset = 29; offset >= 0; offset--) {
    const day = addDays(today, -offset);
    const value = totals.daily.get(day)?.get("active_runs") ?? 0;
    seriesTotal += value;
    series.push({ label: day, value });
  }
  const runsOverTime =
    seriesTotal > 0
      ? lineChart(series, "Active runs over the last 30 days")
      : emptyState("No runs yet.");

  const versionRows: BarRow[] = sortedEntries(totals.metrics.get("app_version"))
    .slice(0, 12)
    .map(([label, value]) => ({ label, value }));
  const osRows: BarRow[] = sortedEntries(totals.metrics.get("os")).map(([label, value]) => ({
    label: humanize(label),
    value,
  }));
  const problemRows: BarRow[] = sortedEntries(totals.metrics.get("failure_code"))
    .slice(0, 8)
    .map(([label, value]) => ({ label: humanize(label), value, tone: "danger" as const }));
  const sharingLevels: readonly (UsageLevel | "custom")[] = [...USAGE_LEVELS, "custom"];
  const sharingRows: BarRow[] = sharingLevels
    .map((level) => ({
      label: level === "custom" ? "Some categories" : USAGE_LEVEL_LABELS[level],
      value: totals.metrics.get("sharing_level")?.get(level) ?? 0,
    }))
    .filter((row) => row.value > 0);
  const failureRuns = metricValue(totals, "failure_runs");

  const crashShareBody =
    basicsReports > 0
      ? `<div class="card-value">${Math.round((crashedReports / basicsReports) * 100)}%</div><p>${escapeHtml(
          `${crashedReports} of ${basicsReports} runs with app basics started after a crash.`,
        )}</p>`
      : emptyState("No runs shared app basics yet.");

  const body = `<h1>Overview</h1>
<p class="lede">From people who chose to share. Every start of the app is its own run, and runs are not linked to each other.</p>
${cardsHtml}
<div class="grid">
<div class="panel panel-wide"><h2>Runs per day</h2>${runsOverTime}${basedOn(seriesTotal, "Last 30 days.")}</div>
${panel(
  "App versions",
  versionRows.length > 0 ? horizontalBarChart(versionRows, "Runs by app version") : emptyState("No app versions shared yet."),
  basicsReports,
)}
${panel(
  "Operating systems",
  osRows.length > 0 ? horizontalBarChart(osRows, "Runs by operating system") : emptyState("No operating systems shared yet."),
  basicsReports,
)}
${panel("Share of runs that crashed", crashShareBody, basicsReports)}
${panel(
  "Top problems",
  problemRows.length > 0 ? horizontalBarChart(problemRows, "Top problem codes") : emptyState("No problems shared yet."),
  failureRuns,
)}
${panel(
  "Sharing level",
  sharingRows.length > 0 ? horizontalBarChart(sharingRows, "Runs by sharing level") : emptyState("No runs yet."),
  totalRuns,
)}
</div>`;
  return layout("Overview", "overview", body, meta.demo);
}

export function renderSetupPage(store: StatsStore, nowMs: number, meta: PageMeta): string {
  const runs = store.loadRuns(nowMs);
  const setupRuns: Array<{ run: StoredRun; setup: NonNullable<NonNullable<StoredRun["state"]["problems"]>["setup"]> }> = [];
  for (const run of runs) {
    const setup = run.state.problems?.setup;
    if (setup !== undefined) setupRuns.push({ run, setup });
  }
  const stepCounts = new Map<string, number>();
  for (const item of setupRuns) {
    stepCounts.set(item.setup.last_step, (stepCounts.get(item.setup.last_step) ?? 0) + 1);
  }
  const funnelRows: BarRow[] = SETUP_STEPS.map((step) => ({
    label: humanize(step),
    value: stepCounts.get(step) ?? 0,
  })).filter((row) => row.value > 0);
  const connected = setupRuns.filter((item) => item.setup.first_phone_connected).length;
  const connectedRows: BarRow[] = [
    { label: "Connected a phone", value: connected },
    { label: "No phone yet", value: setupRuns.length - connected, tone: "danger" as const },
  ].filter((row) => row.value > 0);
  const timeCounts = new Map<string, number>();
  for (const item of setupRuns) {
    timeCounts.set(item.setup.time_taken, (timeCounts.get(item.setup.time_taken) ?? 0) + 1);
  }
  const timeRows: BarRow[] = SETUP_TIME_RANGES.map((range) => ({
    label: rangeLabel(range),
    value: timeCounts.get(range) ?? 0,
  })).filter((row) => row.value > 0);

  const body = `<h1>Setup</h1>
<p class="lede">Where setup stopped, how long it took and whether a phone connected.</p>
<div class="grid">
${panel(
  "Last step reached",
  funnelRows.length > 0 ? horizontalBarChart(funnelRows, "Setup runs by last step") : emptyState("No setup steps shared yet."),
  setupRuns.length,
)}
${panel(
  "First phone",
  connectedRows.length > 0 ? horizontalBarChart(connectedRows, "First phone connected during setup") : emptyState("No setups shared yet."),
  setupRuns.length,
)}
${panel(
  "Time in setup",
  timeRows.length > 0
    ? horizontalBarChart(timeRows, "Time in setup")
    : emptyState("No setup times shared yet."),
  setupRuns.length,
)}
</div>`;
  return layout("Setup", "setup", body, meta.demo);
}

interface PhoneModelStats {
  readonly model: string;
  readonly android: string;
  readonly runs: Set<string>;
  readonly capabilities: Map<PhoneCapability, { worked: number; failed: number }>;
}

type PhoneCapability = (typeof PHONE_CAPABILITIES)[number];

const CAPABILITY_LABELS: Record<PhoneCapability, string> = {
  screen: "Screen",
  files: "Files",
  camera: "Camera",
  "dual-camera": "Dual camera",
  "extra-screen": "Extra screen",
  sound: "Sound",
};

export function renderPhonesPage(
  store: StatsStore,
  nowMs: number,
  meta: PageMeta,
  selectedModel: string,
): string {
  const runs = store.loadRuns(nowMs);
  const phoneRuns = runs.filter((run) => (run.state.phones?.length ?? 0) > 0);
  const stats = new Map<string, PhoneModelStats>();
  for (const run of phoneRuns) {
    for (const phone of run.state.phones ?? []) {
      const key = `${phone.model}\u0000${phone.android}`;
      let entry = stats.get(key);
      if (entry === undefined) {
        const capabilities = new Map<PhoneCapability, { worked: number; failed: number }>();
        for (const capability of PHONE_CAPABILITIES) capabilities.set(capability, { worked: 0, failed: 0 });
        entry = { model: phone.model, android: phone.android, runs: new Set<string>(), capabilities };
        stats.set(key, entry);
      }
      entry.runs.add(run.run);
      for (const capability of PHONE_CAPABILITIES) {
        const result = phone.capabilities[capability];
        const counter = entry.capabilities.get(capability);
        if (counter === undefined) continue;
        if (result.status === "worked") counter.worked += 1;
        if (result.status === "failed") counter.failed += 1;
      }
    }
  }
  const rows = [...stats.values()].toSorted(
    (a, b) => b.runs.size - a.runs.size || a.model.localeCompare(b.model) || a.android.localeCompare(b.android),
  );
  const capabilityHeaders = PHONE_CAPABILITIES.map(
    (capability) => `<th class="num">${escapeHtml(CAPABILITY_LABELS[capability])}</th>`,
  ).join("");
  const tableBody = rows
    .map((row) => {
      const cells = PHONE_CAPABILITIES.map((capability) => {
        const counter = row.capabilities.get(capability);
        const worked = counter?.worked ?? 0;
        const failed = counter?.failed ?? 0;
        const className = worked === 0 && failed === 0 ? ' class="num muted"' : ' class="num"';
        return `<td${className}>${worked} / ${failed}</td>`;
      }).join("");
      return `<tr><td class="nowrap"><a href="/phones?model=${encodeURIComponent(row.model)}">${escapeHtml(row.model)}</a></td><td>${escapeHtml(
        row.android,
      )}</td>${cells}<td class="num">${row.runs.size}</td></tr>`;
    })
    .join("");

  let detail = "";
  if (selectedModel !== "") {
    const failures = new Map<string, { code: string; capability: string; android: string; runs: Set<string> }>();
    for (const run of phoneRuns) {
      for (const phone of run.state.phones ?? []) {
        if (phone.model !== selectedModel) continue;
        for (const capability of PHONE_CAPABILITIES) {
          const result = phone.capabilities[capability];
          if (result.status !== "failed" || result.failure === undefined) continue;
          const key = `${result.failure}\u0000${capability}`;
          let entry = failures.get(key);
          if (entry === undefined) {
            entry = { code: result.failure, capability, android: phone.android, runs: new Set<string>() };
            failures.set(key, entry);
          }
          entry.runs.add(run.run);
        }
      }
    }
    const failureRows = [...failures.values()].toSorted((a, b) => b.runs.size - a.runs.size || a.code.localeCompare(b.code));
    const failureTable =
      failureRows.length === 0
        ? emptyState("No failure codes shared for this phone model.")
        : `<div class="table-wrap"><table><thead><tr><th>Failure code</th><th>Capability</th><th>Android</th><th class="num">Runs</th><th>Example runs</th></tr></thead><tbody>${failureRows
            .map((entry) => {
              const examples = [...entry.runs]
                .slice(0, 3)
                .map((run) => `<a class="mono" href="/runs/${run}">${escapeHtml(run.slice(0, 8))}</a>`)
                .join(" ");
              return `<tr><td class="mono">${escapeHtml(entry.code)}</td><td>${escapeHtml(
                CAPABILITY_LABELS[entry.capability as PhoneCapability] ?? entry.capability,
              )}</td><td>${escapeHtml(entry.android)}</td><td class="num">${entry.runs.size}</td><td>${examples}</td></tr>`;
            })
            .join("")}</tbody></table></div>`;
    detail = panel(`Failure codes for ${selectedModel}`, failureTable, failureRows.reduce((sum, entry) => sum + entry.runs.size, 0));
    detail = `<p><a href="/phones">Show all phones</a></p>${detail}`;
  }

  const body = `<h1>Phones</h1>
<p class="lede">For each phone, the number of runs in which something worked / failed.</p>
<div class="panel panel-wide">
<h2>Phone models</h2>
${
  rows.length === 0
    ? emptyState("No phones shared yet.")
    : `<div class="table-wrap"><table><thead><tr><th>Model</th><th>Android</th>${capabilityHeaders}<th class="num">Runs</th></tr></thead><tbody>${tableBody}</tbody></table></div>`
}
${basedOn(phoneRuns.length)}
</div>
${detail}`;
  return layout("Phones", "phones", body, meta.demo);
}

interface ProblemAggregate {
  readonly key: string;
  readonly code: string;
  readonly version: string;
  readonly count: number;
  readonly runs: Set<string>;
}

export function renderProblemsPage(store: StatsStore, nowMs: number, meta: PageMeta): string {
  const runs = store.loadRuns(nowMs);
  const failureMap = new Map<string, ProblemAggregate>();
  const crashes = new Map<string, { runs: number; crashed: number }>();
  const involvedRuns = new Set<string>();
  const addTo = (
    map: Map<string, ProblemAggregate>,
    code: string,
    version: string,
    runId: string,
  ): void => {
    const key = `${code}\u0000${version}`;
    let entry = map.get(key);
    if (entry === undefined) {
      entry = { key, code, version, count: 0, runs: new Set<string>() };
      map.set(key, entry);
    }
    if (!entry.runs.has(runId)) {
      const next = { ...entry, count: entry.count + 1, runs: new Set([...entry.runs, runId]) };
      map.set(key, next);
      involvedRuns.add(runId);
    }
  };
  for (const run of runs) {
    const version = run.state.basics?.app_version ?? "unknown";
    const codes = new Set<string>();
    for (const failure of run.state.problems?.failures ?? []) codes.add(failure.code);
    for (const phone of run.state.phones ?? []) {
      for (const capability of PHONE_CAPABILITIES) {
        const result = phone.capabilities[capability];
        if (result.status === "failed" && result.failure !== undefined) codes.add(result.failure);
      }
    }
    for (const code of codes) addTo(failureMap, code, version, run.run);
    if (run.state.basics !== undefined) {
      const counts = crashes.get(version) ?? { runs: 0, crashed: 0 };
      counts.runs += 1;
      if (run.state.basics.last_run_crashed) counts.crashed += 1;
      crashes.set(version, counts);
    }
  }
  const failureRows = [...failureMap.values()].toSorted(
    (a, b) => b.count - a.count || a.code.localeCompare(b.code) || a.version.localeCompare(b.version),
  );
  const crashRows = [...crashes.entries()].toSorted((a, b) => b[1].crashed - a[1].crashed || a[0].localeCompare(b[0]));
  const crashBase = crashRows.reduce((sum, [, counts]) => sum + counts.runs, 0);
  const examplesCell = (entry: ProblemAggregate): string =>
    [...entry.runs]
      .slice(0, 3)
      .map((run) => `<a class="mono" href="/runs/${run}">${escapeHtml(run.slice(0, 8))}</a>`)
      .join(" ");
  const failureTable =
    failureRows.length === 0
      ? emptyState("No failure codes shared yet.")
      : `<div class="table-wrap"><table><thead><tr><th>Failure code</th><th>App version</th><th class="num">Runs</th><th>Example runs</th></tr></thead><tbody>${failureRows
          .map(
            (entry) =>
              `<tr><td class="mono">${escapeHtml(entry.code)}</td><td>${escapeHtml(entry.version)}</td><td class="num">${entry.count}</td><td>${examplesCell(
                entry,
              )}</td></tr>`,
          )
          .join("")}</tbody></table></div>`;
  const crashTable =
    crashRows.length === 0
      ? emptyState("No runs with basics shared yet.")
      : `<div class="table-wrap"><table><thead><tr><th>App version</th><th class="num">Starts after a crash</th><th class="num">All starts</th></tr></thead><tbody>${crashRows
          .map(
            ([version, counts]) =>
              `<tr><td>${escapeHtml(version)}</td><td class="num">${counts.crashed}</td><td class="num">${counts.runs}</td></tr>`,
          )
          .join("")}</tbody></table></div>`;
  const body = `<h1>Problems</h1>
<p class="lede">What failed and how often the app crashed, by app version.</p>
<div class="grid">
<div class="panel panel-wide"><h2>Crashes by app version</h2>${crashTable}${basedOn(crashBase)}</div>
<div class="panel panel-wide"><h2>Failure codes by app version</h2>${failureTable}${basedOn(involvedRuns.size)}</div>
</div>`;
  return layout("Problems", "problems", body, meta.demo);
}

function rangeRows(runs: readonly StoredRun[], ranges: readonly string[], pick: (run: StoredRun) => string | undefined): {
  rows: BarRow[];
  count: number;
} {
  const counts = new Map<string, number>();
  let count = 0;
  for (const run of runs) {
    const value = pick(run);
    if (value === undefined) continue;
    count += 1;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const rows = ranges
    .map((range) => ({ label: rangeLabel(range), value: counts.get(range) ?? 0 }))
    .filter((row) => row.value > 0);
  return { rows, count };
}

/** Runs in which an action happened at least once. */
function runsWithAny(counts: Map<string, number>): number {
  let runs = 0;
  for (const [range, count] of counts) if (range !== "0") runs += count;
  return runs;
}

export function renderFeaturesPage(store: StatsStore, nowMs: number, meta: PageMeta): string {
  const runs = store.loadRuns(nowMs);
  const featureRuns = runs.filter((run) => run.state.features !== undefined);
  const featureTotals = new Map<string, { opened: number; worked: number; failed: number }>();
  for (const run of featureRuns) {
    for (const item of run.state.features?.items ?? []) {
      let entry = featureTotals.get(item.feature);
      if (entry === undefined) {
        entry = { opened: 0, worked: 0, failed: 0 };
        featureTotals.set(item.feature, entry);
      }
      if (item.opened) entry.opened += 1;
      if (item.worked) entry.worked += 1;
      if (item.failed) entry.failed += 1;
    }
  }
  const featureRows = [...featureTotals.entries()]
    .filter(([, counts]) => counts.opened + counts.worked + counts.failed > 0)
    .toSorted((a, b) => b[1].opened - a[1].opened || a[0].localeCompare(b[0]));
  const featureMax = Math.max(1, ...featureRows.map(([, counts]) => counts.opened));
  const featureTable =
    featureRows.length === 0
      ? emptyState("No features shared yet.")
      : `<div class="table-wrap"><table><thead><tr><th>Feature</th><th class="bar-col"></th><th class="num">Opened</th><th class="num">Worked</th><th class="num">Failed</th></tr></thead><tbody>${featureRows
        .map(
          ([feature, counts]) =>
            `<tr><td>${escapeHtml(humanize(feature))}</td><td class="bar-col">${barSvg(counts.opened / featureMax, undefined)}</td><td class="num">${counts.opened}</td><td class="num">${counts.worked}</td><td class="num">${counts.failed}</td></tr>`,
        )
        .join("")}</tbody></table></div>`;

  const firstPicture = rangeRows(featureRuns, FIRST_PICTURE_RANGES, (run) => run.state.features?.time_to_first_picture);
  const reconnects = rangeRows(featureRuns, RECONNECT_RANGES, (run) => run.state.features?.reconnects);

  const agentRuns = runs.filter((run) => run.state.agents !== undefined);
  const programCounts = new Map<string, number>();
  for (const run of agentRuns) {
    for (const program of run.state.agents?.programs ?? []) {
      programCounts.set(program, (programCounts.get(program) ?? 0) + 1);
    }
  }
  const programRows: BarRow[] = AGENT_PROGRAMS.map((program) => ({
    label: program,
    value: programCounts.get(program) ?? 0,
  })).filter((row) => row.value > 0);
  let allowed = 0;
  let denied = 0;
  let unanswered = 0;
  for (const run of agentRuns) {
    const permissions = run.state.agents?.permissions;
    if (permissions === undefined) continue;
    allowed += permissions.allowed;
    denied += permissions.denied;
    unanswered += permissions.unanswered;
  }
  const permissionRows: BarRow[] = [
    { label: "Allowed", value: allowed },
    { label: "Denied", value: denied, tone: "secondary" as const },
    { label: "Unanswered", value: unanswered, tone: "danger" as const },
  ].filter((row) => row.value > 0);

  const actionMap = new Map<string, { worked: Map<string, number>; failed: Map<string, number>; runs: number }>();
  let actionRuns = 0;
  for (const run of agentRuns) {
    const actions = run.state.agents?.actions ?? [];
    if (actions.length > 0) actionRuns += 1;
    for (const item of actions) {
      let entry = actionMap.get(item.action);
      if (entry === undefined) {
        entry = { worked: new Map<string, number>(), failed: new Map<string, number>(), runs: 0 };
        actionMap.set(item.action, entry);
      }
      entry.runs += 1;
      entry.worked.set(item.worked, (entry.worked.get(item.worked) ?? 0) + 1);
      entry.failed.set(item.failed, (entry.failed.get(item.failed) ?? 0) + 1);
    }
  }
  const actionRows = [...actionMap.entries()].toSorted((a, b) => b[1].runs - a[1].runs || a[0].localeCompare(b[0]));
  const actionTable =
    actionRows.length === 0
      ? emptyState("No agent actions shared yet.")
      : `<div class="table-wrap"><table><thead><tr><th>Action</th><th class="num">Runs that used it</th><th class="num">Runs where it worked</th><th class="num">Runs where it failed</th></tr></thead><tbody>${actionRows
          .map(
            ([action, entry]) =>
              `<tr><td class="mono">${escapeHtml(action)}</td><td class="num">${entry.runs}</td><td class="num">${runsWithAny(entry.worked)}</td><td class="num">${runsWithAny(entry.failed)}</td></tr>`,
          )
          .join("")}</tbody></table></div>`;

  const body = `<h1>Features and agents</h1>
<p class="lede">Which features were opened, worked or failed, and what agents did.</p>
<div class="grid">
<div class="panel panel-wide"><h2>Features</h2>${featureTable}${basedOn(featureRuns.length)}</div>
${panel(
  "Time to first picture",
  firstPicture.rows.length > 0
    ? horizontalBarChart(firstPicture.rows, "Time to first picture")
    : emptyState("No time to first picture shared yet."),
  firstPicture.count,
)}
${panel(
  "Reconnects",
  reconnects.rows.length > 0
    ? horizontalBarChart(reconnects.rows, "Reconnects")
    : emptyState("No reconnects shared yet."),
  reconnects.count,
)}
${panel(
  "Agent programs",
  programRows.length > 0
    ? horizontalBarChart(programRows, "Agent programs")
    : emptyState("No agents shared yet."),
  agentRuns.length,
)}
${panel(
  "Permission answers",
  permissionRows.length > 0
    ? horizontalBarChart(permissionRows, "Permission answers")
    : emptyState("No permission answers shared yet."),
  agentRuns.length,
)}
<div class="panel panel-wide"><h2>Agent actions</h2>${actionTable}${basedOn(actionRuns)}</div>
</div>`;
  return layout("Features and agents", "features", body, meta.demo);
}

export interface RunFilters {
  readonly version: string;
  readonly os: string;
  readonly phone: string;
  readonly problem: string;
  readonly crashed: boolean;
  readonly timeline: boolean;
}

function hasProblem(run: StoredRun, code: string): boolean {
  if (run.state.problems?.failures.some((failure) => failure.code === code) === true) return true;
  for (const phone of run.state.phones ?? []) {
    for (const capability of PHONE_CAPABILITIES) {
      const result = phone.capabilities[capability];
      if (result.status === "failed" && result.failure === code) return true;
    }
  }
  return false;
}

export function filterRuns(runs: readonly StoredRun[], filters: RunFilters): StoredRun[] {
  return runs.filter((run) => {
    if (filters.version !== "" && run.state.basics?.app_version !== filters.version) return false;
    if (filters.os !== "" && run.state.basics?.os !== filters.os) return false;
    if (filters.phone !== "" && !(run.state.phones ?? []).some((phone) => phone.model === filters.phone)) return false;
    if (filters.problem !== "" && !hasProblem(run, filters.problem)) return false;
    if (filters.crashed && run.state.basics?.last_run_crashed !== true) return false;
    if (filters.timeline && !run.hasTimeline && run.eventCount === 0) return false;
    return true;
  });
}

const MAX_LISTED_RUNS = 100;

export function renderRunsPage(store: StatsStore, nowMs: number, meta: PageMeta, filters: RunFilters): string {
  const allRuns = store.loadRuns(nowMs);
  const runs = filterRuns(allRuns, filters);
  const osOptions = OPERATING_SYSTEMS.map((os) => {
    const selected = filters.os === os ? " selected" : "";
    return `<option value="${escapeHtml(os)}"${selected}>${escapeHtml(humanize(os))}</option>`;
  }).join("");
  const form = `<form class="filters" method="get" action="/runs">
<label class="field"><span>App version</span><input type="text" name="version" value="${escapeHtml(filters.version)}" maxlength="40"></label>
<label class="field"><span>OS</span><select name="os"><option value="">Any OS</option>${osOptions}</select></label>
<label class="field"><span>Phone model</span><input type="text" name="phone" value="${escapeHtml(filters.phone)}" maxlength="40"></label>
<label class="field"><span>Problem code</span><input type="text" name="problem" value="${escapeHtml(filters.problem)}" maxlength="40"></label>
<label class="check"><input type="checkbox" name="crashed" value="1"${filters.crashed ? " checked" : ""}> Crashed</label>
<label class="check"><input type="checkbox" name="timeline" value="1"${filters.timeline ? " checked" : ""}> Shared a timeline</label>
<div class="field"><button type="submit">Filter</button></div>
<div class="field"><a class="button secondary" href="/runs">Clear</a></div>
</form>`;
  const rows = runs
    .slice(0, MAX_LISTED_RUNS)
    .map((run) => {
      const phones = (run.state.phones ?? []).map((phone) => phone.model).join(", ");
      return `<tr>
<td class="nowrap"><a class="mono" href="/runs/${run.run}">${escapeHtml(run.run.slice(0, 8))}</a></td>
<td class="nowrap">${statusPill(run, nowMs)}</td>
<td class="nowrap">${escapeHtml(run.firstDay)}</td>
<td class="nowrap">${escapeHtml(run.state.basics?.app_version ?? "—")}</td>
<td class="nowrap">${escapeHtml(humanize(run.state.basics?.os ?? "—"))}</td>
<td>${phones === "" ? "—" : escapeHtml(phones)}</td>
<td class="num">${run.eventCount}${run.cutOff ? " (cut off)" : ""}</td>
</tr>`;
    })
    .join("");
  const table =
    allRuns.length === 0
      ? emptyState("No runs yet.")
      : runs.length === 0
        ? emptyState("No runs match these filters.")
        : `<div class="table-wrap"><table><thead><tr><th>Run</th><th>Status</th><th>Started</th><th>Version</th><th>OS</th><th>Phones</th><th class="num">Events</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const body = `<h1>Runs</h1>
<p class="lede">Single runs of the last 90 days, newest first.</p>
${form}
<div class="panel panel-wide">${table}${runs.length > MAX_LISTED_RUNS ? `<p class="based">The newest ${MAX_LISTED_RUNS} of ${runs.length} runs. Use the filters to find others.</p>` : basedOn(runs.length)}</div>`;
  return layout("Runs", "runs", body, meta.demo);
}

function describeEvent(event: UsageTimelineEvent): string {
  switch (event.kind) {
    case "page_opened":
      return `Opened ${humanize(event.page)} page`;
    case "setup_step":
      return `Setup step: ${humanize(event.step)}`;
    case "phone_connected":
      return `Phone ${event.phone} connected ${event.connection === "emulator" ? "as an emulator" : event.connection === "usb" ? "over USB" : "over Wi-Fi"}`;
    case "phone_lost":
      return `Phone ${event.phone} lost`;
    case "screen_started":
      return `Phone ${event.phone} screen started`;
    case "screen_first_picture":
      return `Phone ${event.phone} first picture`;
    case "screen_stopped":
      return `Phone ${event.phone} screen stopped`;
    case "screen_failed":
      return `Phone ${event.phone} screen failed: ${humanize(event.code)}`;
    case "feature_opened":
      return `Feature ${humanize(event.feature)} opened`;
    case "feature_worked":
      return `Feature ${humanize(event.feature)} worked`;
    case "feature_failed":
      return `Feature ${humanize(event.feature)} failed: ${humanize(event.code)}`;
    case "button":
      return `Pressed ${humanize(event.control)}`;
    case "agent_connected":
      return `Agent ${event.program} connected`;
    case "agent_action":
      return `Agent action ${event.action}: ${event.outcome}`;
    case "permission_answered":
      return `Permission ${event.permission} answered: ${event.answer}`;
    case "pause":
      return event.paused ? "Agents paused" : "Agents resumed";
    case "problem":
      return `Problem: ${humanize(event.code)}`;
    case "quit":
      return "Quit";
  }
}

function eventPhone(event: UsageTimelineEvent): number | undefined {
  switch (event.kind) {
    case "phone_connected":
    case "phone_lost":
    case "screen_started":
    case "screen_first_picture":
    case "screen_stopped":
    case "screen_failed":
      return event.phone;
    default:
      return undefined;
  }
}

function isProblemEvent(event: UsageTimelineEvent): boolean {
  switch (event.kind) {
    case "problem":
    case "screen_failed":
    case "feature_failed":
      return true;
    case "agent_action":
      return event.outcome === "failed";
    case "permission_answered":
      return event.answer === "denied";
    default:
      return false;
  }
}

export function renderRunPage(store: StatsStore, nowMs: number, meta: PageMeta, runId: string): string {
  const run = store.getRun(runId, nowMs);
  if (run === undefined) {
    return layout(
      "Run not found",
      "runs",
      `<h1>Run not found</h1>${emptyState("That run is not kept.")}<p><a href="/runs">Back to runs</a></p>`,
      meta.demo,
    );
  }
  const events: StoredEvent[] = store.getEvents(run.run);
  const maxT = Math.max(1, ...events.map((item) => item.event.t));
  const phoneNumbers = new Set<number>();
  for (const item of events) {
    const phone = eventPhone(item.event);
    if (phone !== undefined) phoneNumbers.add(phone);
  }
  const lanes =
    phoneNumbers.size === 0
      ? emptyState("No phone events in this timeline.")
      : [...phoneNumbers]
          .toSorted((a, b) => a - b)
          .map((phone) => {
            const markers = events
              .filter((item) => eventPhone(item.event) === phone)
              .map((item) => {
                const event = item.event;
                const x = 12 + (event.t / maxT) * 576;
                const classes = ["lane-marker"];
                if (isProblemEvent(event)) classes.push("problem");
                if (event.kind === "screen_first_picture") classes.push("first-picture");
                return `<circle class="${classes.join(" ")}" cx="${x.toFixed(1)}" cy="34" r="5" data-lane-event data-lane-t="${
                  event.t
                }"><title>${escapeHtml(`${formatTime(event.t)} ${describeEvent(event)}`)}</title></circle>`;
              })
              .join("");
            return `<div class="lane"><p class="lane-title">Phone ${phone}</p><svg viewBox="0 0 600 56" role="img" aria-label="${escapeHtml(
              `Phone ${phone} timeline lane`,
            )}"><line class="lane-track" x1="12" y1="34" x2="588" y2="34"></line>${markers}<text x="12" y="14">${formatTime(
              0,
            )}</text><text x="588" y="14" text-anchor="end">${formatTime(maxT)}</text></svg></div>`;
          })
          .join("");

  const controls =
    events.length === 0
      ? ""
      : `<div class="replay-controls" role="group" aria-label="Timeline replay">
<button type="button" data-action="play">Play</button>
<button type="button" class="secondary" data-action="pause">Pause</button>
<button type="button" class="secondary" data-speed="1" aria-pressed="true">1x</button>
<button type="button" class="secondary" data-speed="10" aria-pressed="false">10x</button>
<button type="button" class="secondary" data-speed="60" aria-pressed="false">60x</button>
<span class="replay-status" data-replay-status role="status"></span>
</div>`;
  const list =
    events.length === 0
      ? emptyState("This run shared no timeline events.")
      : `<ol class="events" data-timeline>${events
          .map((item, index) => {
            const event = item.event;
            const classes = ["event"];
            if (isProblemEvent(event)) {
              classes.push("problem");
              classes.push("failed");
            }
            return `<li class="${classes.join(" ")}" data-event-index="${index}" data-t="${event.t}"><span class="event-time">${formatTime(
              event.t,
            )}</span><span class="event-detail">${escapeHtml(describeEvent(event))}</span></li>`;
          })
          .join("")}</ol>`;

  const cutOffNote = run.cutOff
    ? '<p class="error-text">Timeline was cut off after 20,000 events.</p>'
    : "";
  const body = `<h1>Run <span class="mono">${escapeHtml(run.run)}</span></h1>
${cutOffNote}
<div class="cards">
${card("Status", run.status === "open" ? "Open" : run.status === "ended" ? "Ended" : "Ended unclean", runStatusText(run, nowMs))}
${card("Started day", run.firstDay, `Last part day ${run.lastDay}`)}
${card("Latest part", String(run.latestPart), `${run.eventCount} timeline events`)}
${card("Timeline", run.hasTimeline ? "Shared" : "Not shared", run.cutOff ? "Cut off" : "Complete")}
</div>
<p><a href="/runs">Back to runs</a></p>
<div class="timeline-layout">
<div>${controls}${lanes}</div>
<div>${list}</div>
</div>`;
  return layout(`Run ${run.run.slice(0, 8)}`, "runs", body, meta.demo, { script: true });
}

export function renderLoginPage(csrfToken: string, error?: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Sign in · Ghosthands stats</title>
<link rel="stylesheet" href="/assets/dashboard.css">
</head>
<body>
<div class="login-wrap">
<div class="login-card">
<h1>Ghosthands stats</h1>
<p class="lede">Sign in to see usage totals.</p>
${error === undefined ? "" : `<p class="error-text" role="alert">${escapeHtml(error)}</p>`}
<form method="post" action="/login">
<input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
<label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button type="submit">Sign in</button>
</form>
</div>
</div>
</body>
</html>`;
}

export function renderMessagePage(title: string, message: string): string {
  return layout(title, "", `<h1>${escapeHtml(title)}</h1><p class="empty">${escapeHtml(message)}</p>`, false);
}

export function renderNotFoundPage(): string {
  return renderMessagePage("Not found", "There is nothing at this address.");
}
