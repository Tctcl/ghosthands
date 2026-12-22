import { useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { Icon } from "./Icons";
import {
  actorOf,
  filterTimeline,
  formatTimelineTime,
  readableAction,
  timelineActorLabel,
  timelineEmptyMessage,
  timelineResult,
  TIMELINE_FILTER_LABELS,
  TIMELINE_FILTERS,
  type TimelineFilter,
} from "./timeline";

/** The bottom activity timeline: newest first, filters by actor, collapses to one line. */
export function ActivityTimeline({
  activity,
  collapsed,
  onToggleCollapse,
}: {
  activity: readonly ActivityEntry[];
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const rows = filterTimeline(activity, filter);
  const latest = activity[0];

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
          <Icon name="timeline" size="sm" />
          <span className="timeline-title">Activity</span>
          <Icon name="chevron" size="xs" className={collapsed ? "flip" : undefined} />
        </button>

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

        {collapsed && (
          <span className="timeline-preview small muted">
            {latest === undefined
              ? "No activity yet"
              : `${formatTimelineTime(latest.time)} · ${timelineActorLabel(latest)} · ${readableAction(latest)}`}
          </span>
        )}

        <div className="timeline-meta">
          <span className="small muted">Newest first · text redacted</span>
        </div>
      </div>

      {!collapsed && (
        <div className="tl-list" role="log" aria-label="Recent actions" aria-live="polite">
          {rows.length === 0 ? (
            <p className="small muted tl-empty">{timelineEmptyMessage(filter)}</p>
          ) : (
            rows.slice(0, 40).map((entry, index) => {
              const actor = actorOf(entry);
              const result = timelineResult(entry);
              const resultClass =
                entry.paused === true || entry.held === true
                  ? "tl-result held"
                  : entry.ok
                    ? "tl-result"
                    : "tl-result failed";
              return (
                <div key={`${entry.time}-${entry.agentName}-${index}`} className="tl-row" data-actor={actor}>
                  <span className="tl-time code">{formatTimelineTime(entry.time)}</span>
                  <span className={`actor actor-${actor}`}>
                    <span
                      className="actor-dot"
                      style={{
                        background:
                          actor === "you"
                            ? "var(--lantern)"
                            : `var(--agent-${entry.slot})`,
                      }}
                    />
                    {actor === "script" && <span className="actor-kind">script</span>}
                    {timelineActorLabel(entry)}
                  </span>
                  <span className="tl-action">
                    {readableAction(entry)}
                    <span className="muted"> · {entry.display === undefined || entry.display === "main" ? entry.deviceName : `${entry.deviceName} (${entry.display})`}</span>
                  </span>
                  <span className={resultClass}>{result}</span>
                </div>
              );
            })
          )}
        </div>
      )}
    </footer>
  );
}
