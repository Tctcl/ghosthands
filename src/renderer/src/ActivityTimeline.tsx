import { useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import type { DeviceLook } from "../../shared/looks.js";
import { defaultDeviceLook, deviceColorValue } from "../../shared/looks.js";
import { EvidenceViewer } from "./evidence/EvidenceViewer";
import { Icon } from "./Icons";
import { lookIcon } from "./lookUtils";
import {
  actorOf,
  filterTimeline,
  formatTimelineTime,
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

/** The bottom activity strip: newest first, filters by actor, collapses to one line. */
export function ActivityTimeline({
  activity,
  collapsed,
  onToggleCollapse,
  lookFor,
}: {
  readonly activity: readonly ActivityEntry[];
  readonly collapsed: boolean;
  readonly onToggleCollapse: () => void;
  readonly lookFor?: ((serial: string, deviceName: string) => DeviceLook) | undefined;
}) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [viewerEntry, setViewerEntry] = useState<ActivityEntry>();
  const [clearing, setClearing] = useState(false);
  const [clearStatus, setClearStatus] = useState<string>();
  const rows = filterTimeline(activity, filter);
  const latest = activity[0];
  const hasPictures = activity.some((entry) => entry.hasPicture === true);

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

  return (
    <footer
      className="shell-timeline"
      aria-label="Activity timeline"
      data-collapsed={collapsed ? "true" : "false"}
      data-tour="timeline"
    >
      <div className="timeline-head">
        <button
          type="button"
          className="timeline-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand activity timeline" : "Collapse activity timeline"}
          title={collapsed ? "Expand activity timeline" : "Collapse activity timeline"}
          onClick={onToggleCollapse}
        >
          <span className="timeline-title">Activity</span>
          <Icon name="chevron" size="xs" className={collapsed ? "flip" : undefined} />
        </button>

        {collapsed && (
          <span className="timeline-preview small muted">
            {latest === undefined
              ? "No activity yet. Actions from you, agents and scripts appear here."
              : `${formatTimelineTime(latest.time)} · ${timelineActorLabel(latest)} · ${readableAction(latest)}`}
          </span>
        )}

        {!collapsed && (
          <div className="tl-filters" role="group" aria-label="Filter activity">
            {TIMELINE_FILTERS.map((item) => (
              <button
                key={item}
                type="button"
                className="tl-filter"
                aria-pressed={filter === item}
                onClick={() => setFilter(item)}
              >
                {TIMELINE_FILTER_LABELS[item]}
              </button>
            ))}
          </div>
        )}

        <span className="tl-head-actions">
          {clearStatus !== undefined && (
            <span className="small muted tl-clear-status" role="status">
              {clearStatus}
            </span>
          )}
          {hasPictures && (
            <button type="button" className="btn xs tl-clear" disabled={clearing} onClick={clearPictures}>
              {clearing ? "Clearing" : "Clear pictures"}
            </button>
          )}
        </span>
      </div>

      {!collapsed && (
        <div className="tl-list" role="log" aria-label="Recent actions" aria-live="polite">
          {rows.length === 0 ? (
            <p className="small muted tl-empty">{timelineEmptyMessage(filter)}</p>
          ) : (
            rows.slice(0, 40).map((entry, index) => {
              const actor = actorOf(entry);
              const look = deviceLook(entry);
              const result = resultLabel(entry);
              const actorColor = actor === "you" ? "var(--ink)" : `var(--agent-${entry.slot})`;
              const resultClass =
                entry.paused === true || entry.held === true
                  ? "tl-result held"
                  : entry.ok
                    ? "tl-result"
                    : "tl-result failed";
              return (
                <div key={`${entry.time}-${entry.agentName}-${index}`} className="tl-row">
                  <span className="tl-time code">{formatTimelineTime(entry.time)}</span>
                  <span className="tl-actor" style={{ color: actorColor }}>
                    {timelineActorLabel(entry)}
                  </span>
                  <span className="tl-action">
                    <span className="tl-action-text">
                      {readableAction(entry)}
                      {entry.display !== undefined && entry.display !== "main" && entry.display !== "switch-screen" && (
                        <span className="tl-display"> · {entry.display}</span>
                      )}
                    </span>
                    {entry.hasPicture === true && entry.id !== undefined && (
                      <button
                        type="button"
                        className="btn xs tl-evidence-btn"
                        onClick={() => setViewerEntry(entry)}
                      >
                        Show what it saw
                      </button>
                    )}
                  </span>
                  <span className="tl-device">
                    <span className="tl-device-icon" style={{ color: deviceColorValue(look.color) }}>
                      <Icon name={lookIcon(look.icon)} size="xs" />
                    </span>
                    <span className="tl-device-name">{look.nickname === "" ? entry.deviceName : look.nickname}</span>
                  </span>
                  <span className={resultClass}>{result}</span>
                </div>
              );
            })
          )}
        </div>
      )}
      {viewerEntry !== undefined && (
        <EvidenceViewer
          entry={viewerEntry}
          activity={activity}
          onNavigate={setViewerEntry}
          onClose={() => setViewerEntry(undefined)}
        />
      )}
    </footer>
  );
}
