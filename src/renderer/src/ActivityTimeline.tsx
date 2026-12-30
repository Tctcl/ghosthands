import { useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { appName, withAppNames, type AppNames } from "../../shared/app-names.js";
import type { HelperCard } from "../../shared/helpers.js";
import type { DeviceLook } from "../../shared/looks.js";
import { defaultDeviceLook, deviceColorValue } from "../../shared/looks.js";
import { EvidenceViewer } from "./evidence/EvidenceViewer";
import { activityDeviceKind, kindIcon } from "./deviceKind";
import { HelperColumn } from "./helpers/HelperCards";
import { Icon } from "./Icons";
import type { ActivityView } from "./layout";
import { lookIcon } from "./lookUtils";
import {
  activityTooltip,
  actorOf,
  filterTimeline,
  foldRepeats,
  formatTimelineTime,
  groupTimelineReads,
  pageReadAddress,
  readableAction,
  timelineActorLabel,
  timelineEmptyMessage,
  TIMELINE_FILTER_LABELS,
  TIMELINE_FILTERS,
  type TimelineFilter,
} from "./timeline";

function resultLabel(entry: ActivityEntry): string {
  if (entry.paused === true) return "Paused";
  if (entry.held === true) return "Held";
  if (!entry.ok) return "Failed";
  return "ok";
}

/**
 * The activity list at the right edge, newest first. It shrinks to a rail with one mark per action, or
 * hides. Agents stay visible on the screens either way, through their cursors and badges.
 */
export function ActivityTimeline({
  activity,
  helpers,
  appNames,
  view,
  onView,
  lookFor,
  labelFor,
}: {
  readonly activity: readonly ActivityEntry[];
  /** Helpers running for agents. They get a column of their own while there are any. */
  readonly helpers: readonly HelperCard[];
  readonly appNames: AppNames;
  readonly view: ActivityView;
  readonly onView: (view: ActivityView) => void;
  readonly lookFor?: ((serial: string, deviceName: string) => DeviceLook) | undefined;
  /** The current name of a browser or app, such as the website, instead of its old id. */
  readonly labelFor?: ((serial: string) => string | undefined) | undefined;
}) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [viewerEntry, setViewerEntry] = useState<ActivityEntry>();
  const [clearing, setClearing] = useState(false);
  const [clearStatus, setClearStatus] = useState<string>();
  const [expandedReads, setExpandedReads] = useState<ReadonlySet<string>>(new Set());
  const rows = groupTimelineReads(foldRepeats(filterTimeline(activity, filter)));
  const hasPictures = activity.some((entry) => entry.hasPicture === true);

  const toggleReads = (key: string): void => {
    setExpandedReads((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearPictures = (): void => {
    if (clearing) return;
    setClearing(true);
    setClearStatus(undefined);
    void window.ghosthands.clearEvidencePictures().then(
      () => {
        setClearing(false);
        setClearStatus("Pictures cleared.");
      },
      () => {
        setClearing(false);
        setClearStatus("Could not clear the pictures.");
      },
    );
  };

  const deviceLook = (entry: ActivityEntry): DeviceLook =>
    lookFor?.(entry.serial, entry.deviceName) ?? defaultDeviceLook(entry.serial, entry.deviceName, "android");

  const viewer = viewerEntry !== undefined && (
    <EvidenceViewer entry={viewerEntry} activity={activity} onNavigate={setViewerEntry} onClose={() => setViewerEntry(undefined)} />
  );
  const actorColor = (entry: ActivityEntry): string => (actorOf(entry) === "you" ? "var(--ink)" : `var(--agent-${entry.slot})`);

  if (view === "hidden") return <>{viewer}</>;

  if (view === "minimal") {
    return (
      <aside className="shell-timeline" data-view="minimal" data-tour="timeline" aria-label="Activity">
        <div className="tl-min-head">
          <button type="button" className="icon-btn sm" aria-label="Show the full activity list" title="Show the full activity list" onClick={() => onView("full")}>
            <Icon name="chevron" size="sm" className="to-left" />
          </button>
        </div>
        {helpers.map((card) => {
          const text = `${card.title} helper for ${card.agentName}: ${card.message}`;
          return (
            <button key={card.id} type="button" className="icon-btn sm tl-min-helper" aria-label={text} title={text} onClick={() => onView("full")}>
              <Icon name={card.madeBy === undefined ? "chess" : "layers"} size="sm" />
            </button>
          );
        })}
        <div className="tl-min-list" role="log" aria-label="Recent actions">
          {activity.slice(0, 40).map((entry, index) => {
            const text = `${timelineActorLabel(entry)}: ${withAppNames(readableAction(entry), appNames)}${entry.ok ? "" : ` (${resultLabel(entry).toLowerCase()})`}`;
            return (
              <button key={`${entry.time}-${index}`} type="button" className="tl-min-row" aria-label={text} title={activityTooltip(entry)} onClick={() => onView("full")}>
                <span className={entry.ok ? "tl-min-dot ok" : "tl-min-dot"} style={{ color: actorColor(entry) }} />
                {formatTimelineTime(entry.time).slice(0, 5)}
              </button>
            );
          })}
        </div>
        {viewer}
      </aside>
    );
  }

  return (
    <aside className="shell-timeline" data-view="full" data-helpers={helpers.length > 0} data-tour="timeline" aria-label="Activity">
      {helpers.length > 0 && <HelperColumn cards={helpers.map((card) => ({ ...card, app: appName(card.app, appNames) }))} />}
      <header className="timeline-head">
        <h2 className="timeline-title">Activity</h2>
        <button type="button" className="icon-btn sm" aria-label="Shrink the activity list" title="Shrink" onClick={() => onView("minimal")}>
          <Icon name="chevron" size="sm" className="to-right" />
        </button>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Hide the activity list"
          title="Hide. Open it again from the left edge."
          onClick={() => onView("hidden")}
        >
          <Icon name="x" size="sm" />
        </button>
      </header>
      <div className="tl-filters" role="group" aria-label="Filter activity">
        {TIMELINE_FILTERS.map((item) => (
          <button key={item} type="button" className="tl-filter" aria-pressed={filter === item} onClick={() => setFilter(item)}>
            {TIMELINE_FILTER_LABELS[item]}
          </button>
        ))}
      </div>
      <div className="tl-list" role="log" aria-label="Recent actions" aria-live="polite">
        {rows.length === 0 ? (
          <p className="small muted tl-empty">{timelineEmptyMessage(filter)}</p>
        ) : (
          rows.slice(0, 60).map((group, index) => {
            if (group.kind === "reads") {
              const first = group.rows[0];
              if (first === undefined) return null;
              const entry = first.entry;
              const look = deviceLook(entry);
              const kind = activityDeviceKind(entry);
              const waiting = entry.paused === true || entry.held === true;
              const deviceLabel = labelFor?.(entry.serial) ?? (look.nickname === "" ? entry.deviceName : look.nickname);
              const key = `reads-${entry.time}-${entry.agentName}-${index}`;
              const expanded = expandedReads.has(key);
              return (
                <div key={key} className="tl-row tl-read-group">
                  <button
                    type="button"
                    className="tl-read-toggle"
                    aria-expanded={expanded}
                    title={group.fullAddresses.join("\n")}
                    onClick={() => toggleReads(key)}
                  >
                    <span className="tl-read-title">
                      Read {group.pages} {group.pages === 1 ? "page" : "pages"}
                    </span>
                    <span className="tl-read-sites">{group.addresses.join(", ")}</span>
                    <Icon name="chevron" size="xs" className="tl-read-chevron" />
                  </button>
                  <span className="tl-meta">
                    <span className="tl-time">{formatTimelineTime(entry.time)}</span>
                    <span className="tl-actor" style={{ color: actorColor(entry) }}>
                      {timelineActorLabel(entry)}
                    </span>
                    <span
                      className={`tl-device-icon is-${kind}`}
                      style={kind === "phone" ? { color: deviceColorValue(look.color) } : undefined}
                      title={entry.deviceName}
                    >
                      <Icon name={kind === "phone" ? lookIcon(look.icon) : kindIcon(kind)} size="xs" />
                    </span>
                    <span className="tl-device">{deviceLabel}</span>
                    {(waiting || !entry.ok) && <span className={waiting ? "tl-result held" : "tl-result failed"}>{resultLabel(entry)}</span>}
                  </span>
                  {expanded && (
                    <ul className="tl-read-list">
                      {group.rows.map((row, subIndex) => (
                        <li key={`${row.entry.time}-${subIndex}`} className="tl-read-item" title={activityTooltip(row.entry)}>
                          <span>{withAppNames(readableAction(row.entry), appNames)}</span>
                          <span className="tl-time">{formatTimelineTime(row.entry.time)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            }
            const { entry, times } = group.row;
            const look = deviceLook(entry);
            const kind = activityDeviceKind(entry);
            const waiting = entry.paused === true || entry.held === true;
            const readable = withAppNames(readableAction(entry), appNames);
            const deviceLabel = labelFor?.(entry.serial) ?? (look.nickname === "" ? entry.deviceName : look.nickname);
            const readClass = pageReadAddress(entry) === undefined ? "tl-action" : "tl-action tl-read-action";
            return (
              <div key={`${entry.time}-${entry.agentName}-${index}`} className="tl-row">
                <span className={readClass} title={activityTooltip(entry)}>
                  {readable}
                  {times > 1 && `, ${times} times`}
                  {entry.display !== undefined && entry.display !== "main" && entry.display !== "switch-screen" && (
                    <span className="tl-display"> · {entry.display}</span>
                  )}
                </span>
                <span className="tl-meta">
                  <span className="tl-time">{formatTimelineTime(entry.time)}</span>
                  <span className="tl-actor" style={{ color: actorColor(entry) }}>
                    {timelineActorLabel(entry)}
                  </span>
                  <span
                    className={`tl-device-icon is-${kind}`}
                    style={kind === "phone" ? { color: deviceColorValue(look.color) } : undefined}
                    title={entry.deviceName}
                  >
                    <Icon name={kind === "phone" ? lookIcon(look.icon) : kindIcon(kind)} size="xs" />
                  </span>
                  <span className="tl-device">{deviceLabel}</span>
                  {(waiting || !entry.ok) && <span className={waiting ? "tl-result held" : "tl-result failed"}>{resultLabel(entry)}</span>}
                </span>
                {entry.hasPicture === true && entry.id !== undefined && (
                  <button type="button" className="btn xs" onClick={() => setViewerEntry(entry)}>
                    Show what it saw
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
      {(hasPictures || clearStatus !== undefined) && (
        <footer className="tl-foot">
          {hasPictures && (
            <button type="button" className="btn xs" disabled={clearing} onClick={clearPictures}>
              {clearing ? "Clearing" : "Clear pictures"}
            </button>
          )}
          {clearStatus !== undefined && (
            <span className="small muted" role="status">
              {clearStatus}
            </span>
          )}
        </footer>
      )}
      {viewer}
    </aside>
  );
}
