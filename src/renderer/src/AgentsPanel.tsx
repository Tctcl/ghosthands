import { useState } from "react";
import type { AgentCapability, AgentsState, NamedToken } from "../../shared/agents.js";

const MASKED_TOKEN = `gh_${"•".repeat(43)}`;

function capabilityWords(capability: AgentCapability): string {
  switch (capability) {
    case "view":
      return "see the screen";
    case "control":
      return "control";
    case "front_camera":
      return "front camera";
    case "back_camera":
      return "back camera";
    case "mic":
      return "microphone";
    case "device_audio":
      return "device audio";
    case "clipboard":
      return "clipboard";
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(0, 10);
}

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

  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [createdToken, setCreatedToken] = useState<NamedToken>();
  const [namedSecrets, setNamedSecrets] = useState<Readonly<Record<string, string>>>({});
  const [shownNamedId, setShownNamedId] = useState<string>();
  const [confirmingRevokeId, setConfirmingRevokeId] = useState<string>();
  const [confirmingPermissionId, setConfirmingPermissionId] = useState<string>();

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

  const secretFor = async (id: string): Promise<string | undefined> => {
    const existing = namedSecrets[id];
    if (existing !== undefined) return existing;
    const list = await window.ghosthands.namedTokens();
    const next: Record<string, string> = {};
    for (const entry of list) next[entry.id] = entry.token;
    setNamedSecrets((current) => ({ ...current, ...next }));
    return next[id];
  };

  const createNamed = async (): Promise<void> => {
    if (newName.trim() === "" || creating) return;
    setCreating(true);
    setCreateError(undefined);
    try {
      const result = await window.ghosthands.createNamedToken(newName);
      if (result.ok) {
        setCreatedToken(result.token);
        setNamedSecrets((current) => ({ ...current, [result.token.id]: result.token.token }));
        setNewName("");
      } else {
        setCreateError(result.error);
      }
    } catch {
      setCreateError("Could not create the token. Try again.");
    } finally {
      setCreating(false);
    }
  };

  const toggleNamed = (id: string): void => {
    if (shownNamedId === id) {
      setShownNamedId(undefined);
      return;
    }
    void secretFor(id).then((secret) => {
      if (secret !== undefined) setShownNamedId(id);
    });
  };

  const copyNamed = (id: string): void => {
    void secretFor(id).then((secret) => {
      if (secret !== undefined) copy(`named-${id}`, secret);
    });
  };

  const revokeNamed = async (id: string): Promise<void> => {
    await window.ghosthands.revokeNamedToken(id);
    setConfirmingRevokeId(undefined);
    if (shownNamedId === id) setShownNamedId(undefined);
    if (createdToken?.id === id) setCreatedToken(undefined);
  };

  const revokePermission = async (id: string): Promise<void> => {
    await window.ghosthands.revokePermission(id);
    setConfirmingPermissionId(undefined);
  };

  const namedTokens = state?.namedTokens ?? [];
  const permissions = state?.permissions ?? [];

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
              Secure storage isn't available on this computer, so tokens are saved in a plain file that only your user
              can read.
            </p>
          )}

          {confirmingRegenerate ? (
            <div className="confirm-row">
              <p className="small muted">
                Replace the shared token? The old token stops working right away, so every agent using it needs the new
                one. Named tokens keep working.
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

          <div className="named-tokens">
            <div className="server-head">
              <span className="label">Named tokens</span>
              <span className="small muted">{namedTokens.length}</span>
            </div>
            <p className="small muted token-note">
              A named token gives a script or agent a fixed name and colour, shown as verified.
            </p>

            {createdToken !== undefined && (
              <div className="token-reveal">
                <span className="small">
                  New token <strong className="code">{createdToken.name}</strong>. Copy it now and keep it private.
                </span>
                <div className="token-row">
                  <code className="code token-value">{createdToken.token}</code>
                  <button
                    type="button"
                    className="button compact"
                    onClick={() => copy(`named-${createdToken.id}`, createdToken.token)}
                  >
                    {copied === `named-${createdToken.id}` ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}

            {namedTokens.length > 0 && (
              <ul className="named-token-list">
                {namedTokens.map((entry) => {
                  const shownSecret = shownNamedId === entry.id ? namedSecrets[entry.id] : undefined;
                  return (
                    <li key={entry.id} className="named-token-row">
                      <div className="named-token-head">
                        <span className="swatch" style={{ background: `var(--agent-${entry.slot})` }} />
                        <span className="code agent-name">{entry.name}</span>
                        <span className="small muted">{formatDate(entry.created)}</span>
                      </div>
                      {shownSecret !== undefined && (
                        <div className="token-row">
                          <code className="code token-value">{shownSecret}</code>
                        </div>
                      )}
                      {confirmingRevokeId === entry.id ? (
                        <div className="confirm-row">
                          <p className="small muted">
                            Revoke {entry.name}? Scripts using it stop working right away.
                          </p>
                          <div className="confirm-actions">
                            <button
                              type="button"
                              className="button compact"
                              onClick={() => setConfirmingRevokeId(undefined)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="button compact"
                              onClick={() => void revokeNamed(entry.id)}
                            >
                              Revoke token
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="compact-actions">
                          <button
                            type="button"
                            className="button compact"
                            aria-pressed={shownNamedId === entry.id}
                            onClick={() => toggleNamed(entry.id)}
                          >
                            {shownNamedId === entry.id ? "Hide" : "Show"}
                          </button>
                          <button type="button" className="button compact" onClick={() => copyNamed(entry.id)}>
                            {copied === `named-${entry.id}` ? "Copied" : "Copy"}
                          </button>
                          <button
                            type="button"
                            className="button compact"
                            onClick={() => setConfirmingRevokeId(entry.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="name-form">
              <input
                className="panel-input"
                type="text"
                value={newName}
                placeholder="Name, such as nightly-check"
                aria-label="Named token name"
                maxLength={64}
                disabled={creating}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void createNamed();
                  }
                }}
              />
              <button
                type="button"
                className="button compact"
                disabled={creating || newName.trim() === ""}
                onClick={() => void createNamed()}
              >
                {creating ? "Adding" : "Add token"}
              </button>
            </div>
            {createError !== undefined && <p className="small error-text">{createError}</p>}
          </div>

          <div className="saved-permissions">
            <div className="server-head">
              <span className="label">Saved permissions</span>
              <span className="small muted">{permissions.length}</span>
            </div>
            {permissions.length === 0 ? (
              <p className="small muted token-note">
                No saved permissions. Use Always allow for this device on a prompt to remember one.
              </p>
            ) : (
              <ul className="permission-list">
                {permissions.map((grant) => (
                  <li key={grant.id} className="permission-row">
                    <div className="permission-text">
                      <span className="code agent-name">{grant.agentName}</span>
                      <span className="small muted">
                        {capabilityWords(grant.capability)} on {grant.deviceName}
                      </span>
                    </div>
                    {confirmingPermissionId === grant.id ? (
                      <div className="confirm-actions">
                        <button
                          type="button"
                          className="button compact"
                          onClick={() => setConfirmingPermissionId(undefined)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="button compact"
                          onClick={() => void revokePermission(grant.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="button compact"
                        onClick={() => setConfirmingPermissionId(grant.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="agent-list-wrap">
        <span className="label muted">Connected</span>
        {state !== undefined && state.connected.length > 0 ? (
          <ul className="agent-list">
            {state.connected.map((agent, index) => (
              <li key={`${agent.nickname}-${index}`} className="agent-row">
                <span className="swatch" style={{ background: `var(--agent-${agent.slot})` }} />
                <span className="code agent-name">{agent.nickname}</span>
                {agent.verified === true && <span className="chip label">verified</span>}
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
