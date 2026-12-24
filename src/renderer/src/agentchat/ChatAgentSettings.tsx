import type { AcpAgentId } from "../../../shared/acp.js";
import { chatAgentFor, isUsable } from "./chooseAgent";
import { useDetectedAgents } from "./useDetectedAgents";
import "./agentchat.css";

/** Settings: which installed agent answers in the sidebar. */
export function ChatAgentSettings({
  chosen,
  onChoose,
}: {
  readonly chosen: AcpAgentId | null;
  readonly onChoose: (id: AcpAgentId) => void;
}) {
  const { agents, loading, error, refresh } = useDetectedAgents();
  const current = chatAgentFor(agents, chosen)?.id;
  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <h3 className="label">Agent in the sidebar</h3>
        <button type="button" className="btn sm" disabled={loading} onClick={refresh}>
          Check again
        </button>
      </div>
      <p className="small muted">
        Uses an agent installed on this PC, with its own account and model. Ghosthands connects it for you.
      </p>
      <ul className="agentchat-agents" role="radiogroup" aria-label="Agent in the sidebar">
        {agents.map((agent) => {
          const usable = isUsable(agent);
          const selected = agent.id === current;
          return (
            <li key={agent.id} className="agentchat-agent" data-selected={selected ? "true" : "false"}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                className="agentchat-agent-button"
                disabled={!usable}
                onClick={() => onChoose(agent.id)}
              >
                <span className="agentchat-agent-dot" data-installed={usable ? "true" : "false"} aria-hidden="true" />
                <span className="agentchat-agent-name">{agent.name}</span>
                <span className="agentchat-agent-state" data-installed={usable ? "true" : "false"}>
                  {!agent.installed ? "not installed" : usable ? "installed" : "can't be started"}
                </span>
              </button>
              {!usable && (
                <a className="agentchat-install" href={agent.installHelpUrl} target="_blank" rel="noreferrer">
                  How to install
                </a>
              )}
              {agent.reason !== undefined && <p className="agentchat-agent-reason small muted">{agent.reason}</p>}
            </li>
          );
        })}
      </ul>
      {loading && agents.length === 0 && <p className="small muted">Checking installed agents.</p>}
      {error !== undefined && (
        <p className="small agentchat-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
