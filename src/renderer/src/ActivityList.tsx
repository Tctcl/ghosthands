import type { ActivityEntry } from "../../shared/agents.js";

export function ActivityList({ activity }: { activity: readonly ActivityEntry[] }) {
  if (activity.length === 0) {
    return <p className="small muted">Nothing yet. Agent actions show up here.</p>;
  }
  return (
    <ol className="activity">
      {activity.slice(0, 30).map((entry, i) => (
        <li key={`${entry.time}-${i}`} className={entry.ok ? "small" : "small failed"}>
          <span className="swatch" style={{ background: `var(--agent-${entry.slot})` }} />
          <span>
            <span className="code">{entry.agentName}</span>
            {entry.verified === true && (
              <>
                {" "}
                <span className="chip label">verified</span>
              </>
            )}{" "}
            {entry.summary}
            {entry.ok ? "" : " (refused or failed)"}
            <span className="muted">
              {" "}
              · {entry.deviceName} · {new Date(entry.time).toLocaleTimeString()}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
