import { useEffect, useState } from "react";
import type { AgentsState } from "../../../shared/agents.js";
import { AgentClients } from "../AgentClients";
import { Icon } from "../Icons";
import { agentStatusLabel, isUsable } from "../agentchat/chooseAgent";
import { maskToken, type DetectedAgent } from "./setupDetection";
import { GlobeIcon, LockIcon } from "./SetupIcons";

export function AgentsStep({ detectedAgents }: { readonly detectedAgents?: readonly DetectedAgent[] }) {
  const [state, setState] = useState<AgentsState>();
  const [token, setToken] = useState<string>();
  const [copied, setCopied] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.agentsState().then(
      (next) => {
        if (!cancelled) setState(next);
      },
      () => undefined,
    );
    void window.ghosthands.agentsToken().then(
      (next) => {
        if (!cancelled) setToken(next);
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "state") setState(event.state);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const port = state?.port ?? 47110;
  const endpoint = `http://127.0.0.1:${port}/mcp`;
  const agents = detectedAgents ?? [];

  const copy = async (key: string, text: string): Promise<void> => {
    try {
      await window.ghosthands.copyText(text);
      setCopied(key);
    } catch {
      // Leave the button ready to try again.
    }
  };

  const copyToken = async (): Promise<void> => {
    let value = token;
    if (value === undefined) {
      try {
        value = await window.ghosthands.agentsToken();
        if (value !== undefined) setToken(value);
      } catch {
        return;
      }
    }
    if (value !== undefined) await copy("token", value);
  };

  return (
    <div className="setup-agents-grid">
      <section className="setup-card setup-agent-card" aria-label="In-app agent">
        <span className="setup-card-kicker">In-app agent</span>
        <h2 className="setup-agent-heading">Ask in the agent sidebar</h2>
        <p className="setup-card-text">Click Agent on the left. Pick which agent answers in Settings, Agents and permissions.</p>
        {agents.length > 0 && (
          <ul className="setup-agent-list">
            {agents.map((agent) => {
              const usable = isUsable(agent);
              return (
                <li key={agent.id} className="setup-agent-row" data-installed={usable ? "true" : "false"}>
                  <span className={`dot ${usable ? "ready" : ""}`} />
                  <span className="setup-agent-name">{agent.name}</span>
                  <span className="setup-agent-status">{agentStatusLabel(agent)}</span>
                  {usable && (
                    <span className="setup-agent-check">
                      <Icon name="check" size="sm" />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="setup-agent-foot">Agents see the panels you allow and ask before anything risky.</p>
      </section>

      <section className="setup-card setup-agent-card" aria-label="Outside agent">
        <span className="setup-card-kicker">Outside agent</span>
        <h2 className="setup-agent-heading">Connect an outside agent</h2>
        <p className="setup-card-text">Point an MCP client at this address on this PC.</p>

        <div className="setup-agent-field">
          <span className="setup-field-label">MCP address</span>
          <div className="setup-copy-field">
            <span className="setup-copy-icon">
              <GlobeIcon size={14} />
            </span>
            <code className="setup-copy-value">{endpoint}</code>
            <button type="button" className="btn xs" onClick={() => void copy("address", endpoint)}>
              {copied === "address" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="setup-agent-field">
          <span className="setup-field-label">Shared token</span>
          <div className="setup-copy-field">
            <span className="setup-copy-icon">
              <LockIcon size={14} />
            </span>
            <code className="setup-copy-value">{maskToken(token)}</code>
            <button type="button" className="btn xs" onClick={() => void copyToken()}>
              {copied === "token" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <p className="setup-agent-foot">
          This is the shared token. Agents that use it choose their own names. Manage tokens in Settings &rarr; Agents
          and permissions.
        </p>
      </section>

      <section className="setup-card setup-agent-card setup-agent-clients" aria-label="Installed agents">
        <span className="setup-card-kicker">Installed agents</span>
        <h2 className="setup-agent-heading">Set up an installed agent</h2>
        <p className="setup-card-text">
          Ghosthands can add itself to the config file of an agent installed on this PC. You see the change before it
          is written.
        </p>
        <AgentClients />
      </section>
    </div>
  );
}
