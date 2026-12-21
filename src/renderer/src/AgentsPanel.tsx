import { useState } from "react";
import type { AgentsState } from "../../shared/agents.js";

const MASKED_TOKEN = `gh_${"•".repeat(43)}`;

export function AgentsPanel({
  state,
  onConfigureAgents = () => undefined,
}: {
  state: AgentsState | undefined;
  /** Placeholder action for the future agent setup flow. App.tsx passes it once that exists. */
  onConfigureAgents?: () => void;
}) {
  const [token, setToken] = useState<string>();
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<string>();
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);

  const url = state === undefined ? undefined : `http://127.0.0.1:${state.port}/mcp`;

  const loadToken = async (): Promise<string | undefined> => {
    if (token !== undefined) return token;
    const value = await window.ghosthands.agentsToken();
    if (value !== undefined) setToken(value);
    return value;
  };

  const copy = (key: string, text: string): void => {
    void window.ghosthands.copyText(text).then(() => setCopied(key));
  };

  const toggleToken = (): void => {
    if (shown) {
      setShown(false);
      return;
    }
    void loadToken().then((value) => {
      if (value !== undefined) setShown(true);
    });
  };

  const copyToken = (): void => {
    void loadToken().then((value) => {
      if (value !== undefined) copy("token", value);
    });
  };

  const regenerate = async (): Promise<void> => {
    await window.ghosthands.regenerateToken();
    setToken(undefined);
    setShown(false);
    setCopied(undefined);
    setConfirmingRegenerate(false);
  };

  return (
    <div className="panel-section">
      <div className="section-head">
        <span className="label">Agents</span>
        <span className="small">{state?.connected.length ?? 0}</span>
      </div>

      {state !== undefined && (
        <div className="agent-server">
          <div className="server-head">
            <span className="label">MCP server</span>
            <span className="server-status small muted">
              <span className={`dot ${state.listening ? "ready" : "warn"}`} />
              {state.listening ? "Listening" : "Stopped"}
            </span>
          </div>

          {url !== undefined && (
            <div className="token-row">
              <code className="code token-value">{url}</code>
              <button type="button" className="button compact" onClick={() => copy("url", url)}>
                {copied === "url" ? "Copied" : "Copy"}
              </button>
            </div>
          )}

          {!state.listening && state.error !== undefined && (
            <p className="notice small">
              <strong>Agents can't connect.</strong> {state.error}
            </p>
          )}

          <div className="token-row">
            <code className="code token-value">{shown && token !== undefined ? token : MASKED_TOKEN}</code>
            <button type="button" className="button compact" aria-pressed={shown} onClick={toggleToken}>
              {shown ? "Hide" : "Show"}
            </button>
            <button type="button" className="button compact" onClick={copyToken}>
              {copied === "token" ? "Copied" : "Copy"}
            </button>
          </div>

          {state.tokenStored === "plain" && (
            <p className="small muted token-note">
              Secure storage isn't available on this computer, so the token is saved in a plain file that only your user
              can read.
            </p>
          )}

          {confirmingRegenerate ? (
            <div className="confirm-row">
              <p className="small muted">
                Replace the token? The old token stops working right away, so every agent needs the new one.
              </p>
              <div className="confirm-actions">
                <button type="button" className="button compact" onClick={() => setConfirmingRegenerate(false)}>
                  Cancel
                </button>
                <button type="button" className="button compact" onClick={() => void regenerate()}>
                  Replace token
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="button compact" onClick={() => setConfirmingRegenerate(true)}>
              Regenerate
            </button>
          )}
        </div>
      )}

      <div className="agent-list-wrap">
        <span className="label muted">Connected</span>
        {state !== undefined && state.connected.length > 0 ? (
          <ul className="agent-list">
            {state.connected.map((agent) => (
              <li key={agent.nickname} className="agent-row">
                <span className="swatch" style={{ background: `var(--agent-${agent.slot})` }} />
                <span className="code agent-name">{agent.nickname}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">No agents connected.</p>
        )}
      </div>

      {/* Placeholder: App.tsx will pass onConfigureAgents once the configuration screen is built. */}
      <button type="button" className="button configure-agents" onClick={onConfigureAgents}>
        Configure agents
      </button>
    </div>
  );
}
