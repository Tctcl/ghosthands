import { useState } from "react";
import type {
  ActivityEntry,
  AgentCapability,
  AgentsState,
  NamedToken,
  PermissionAnswer,
  PermissionPrompt,
} from "../../shared/agents.js";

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
    case "rescue":
      return "rescue tools";
    case "admin":
      return "token admin";
  }
}

function promptCapability(capability: AgentCapability): string {
  switch (capability) {
    case "view":
      return "see the screen";
    case "control":
      return "control the device";
    case "front_camera":
      return "use the front camera";
    case "back_camera":
      return "use the back camera";
    case "mic":
      return "use the microphone";
    case "device_audio":
      return "listen to device audio";
    case "clipboard":
      return "use the clipboard";
    case "rescue":
      return "use the rescue tools";
    case "admin":
      return "change tokens or permissions";
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(0, 10);
}

function presenceText(
  agentName: string,
  activity: readonly ActivityEntry[],
  now: number,
): string {
  const recent = activity.find(
    (entry) => entry.agentName === agentName && now - Date.parse(entry.time) < 2 * 60_000,
  );
  if (recent === undefined) return "Idle";
  return `Active · ${recent.deviceName}`;
}

export function AgentsPanel({
  state,
  prompts = [],
  activity = [],
  now,
  onAnswer,
  onConfigureAgents = () => undefined,
}: {
  state: AgentsState | undefined;
  prompts?: readonly PermissionPrompt[];
  activity?: readonly ActivityEntry[];
  now: number;
  onAnswer?: (id: string, answer: PermissionAnswer) => void;
  onConfigureAgents?: () => void;
}) {
  const [tab, setTab] = useState<"agents" | "tokens">("agents");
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
    <div className="panel-stack agents-panel">
      <header className="panel-head">
        <h2>Agents</h2>
        <p>Connected agents, permissions and tokens.</p>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Agents sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "agents"}
          onClick={() => setTab("agents")}
        >
          Agents
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "tokens"}
          onClick={() => setTab("tokens")}
        >
          Tokens
        </button>
      </div>

      {tab === "agents" ? (
        <div className="panel-content" role="tabpanel" aria-label="Agents and permissions">
          <section className="panel-section">
            <div className="section-label">
              <span>Agents</span>
              <span className="label-extra">{state?.connected.length ?? 0} connected</span>
            </div>
            {state !== undefined && state.connected.length > 0 ? (
              <ul className="agent-list">
                {state.connected.map((agent, index) => (
                  <li key={`${agent.nickname}-${index}`} className="agent-row">
                    <span className="swatch" style={{ background: `var(--agent-${agent.slot})` }} />
                    <span className="agent-copy">
                      <span className="agent-name code">{agent.nickname}</span>
                      <span className="small muted">{presenceText(agent.nickname, activity, now)}</span>
                    </span>
                    {agent.verified === true && <span className="chip">verified</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">No agents connected. Create a token in Tokens, then point your agent at the endpoint.</p>
            )}
          </section>

          <section className="panel-section">
            <div className="section-label">
              <span>Permissions</span>
              <span className="label-extra">{prompts.length} waiting</span>
            </div>
            {prompts.length === 0 ? (
              <p className="small muted">No requests waiting.</p>
            ) : (
              <ul className="permission-list">
                {prompts.map((prompt) => (
                  <li key={prompt.id} className="card perm-card">
                    <div className="perm-text small">
                      <span className="dot" style={{ background: `var(--agent-${prompt.slot})` }} />
                      <span>
                        <code className="code">{prompt.agentName}</code> wants to {promptCapability(prompt.capability)} of{" "}
                        {prompt.deviceName}.
                      </span>
                    </div>
                    <div className="compact-actions">
                      <button type="button" className="btn xs primary" onClick={() => onAnswer?.(prompt.id, "allow")}>
                        Allow once
                      </button>
                      <button type="button" className="btn xs" onClick={() => onAnswer?.(prompt.id, "always")}>
                        Always allow for this device
                      </button>
                      <button type="button" className="btn xs ghost" onClick={() => onAnswer?.(prompt.id, "deny")}>
                        Deny
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <details className="panel-disclosure" open={permissions.length > 0}>
              <summary>Saved permissions ({permissions.length})</summary>
              {permissions.length === 0 ? (
                <p className="small muted">No saved permissions. Use Always allow on a prompt to remember one.</p>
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
                            className="btn xs"
                            onClick={() => setConfirmingPermissionId(undefined)}
                          >
                            Cancel
                          </button>
                          <button type="button" className="btn xs" onClick={() => void revokePermission(grant.id)}>
                            Revoke
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => setConfirmingPermissionId(grant.id)}
                        >
                          Revoke
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </section>

          <div className="panel-foot">
            <p className="hint">Permission prompts appear in every mode. Agents only see devices whose screen is open.</p>
            <button type="button" className="btn sm" onClick={onConfigureAgents}>
              Configure agents
            </button>
          </div>
        </div>
      ) : (
        <div className="panel-content" role="tabpanel" aria-label="Tokens and endpoint">
          {state === undefined ? (
            <p className="small muted">Reading the MCP server state.</p>
          ) : (
            <>
              <section className="panel-section">
                <div className="section-label">
                  <span>MCP server</span>
                  <span className="label-extra">
                    <span className={`dot ${state.listening ? "ecto" : "warn"}`} />
                    {state.listening ? "Listening" : "Stopped"}
                  </span>
                </div>
                {url !== undefined && (
                  <div className="token-row">
                    <code className="code token-value">{url}</code>
                    <button type="button" className="btn xs" onClick={() => copy("url", url)}>
                      {copied === "url" ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}
                {!state.listening && state.error !== undefined && (
                  <p className="notice small">
                    <strong>Agents can't connect.</strong> {state.error}
                  </p>
                )}
              </section>

              <section className="panel-section">
                <div className="section-label">
                  <span>Shared token</span>
                </div>
                <div className="token-row">
                  <code className="code token-value">{shown && token !== undefined ? token : MASKED_TOKEN}</code>
                  <button type="button" className="btn xs" aria-pressed={shown} onClick={toggleToken}>
                    {shown ? "Hide" : "Show"}
                  </button>
                  <button type="button" className="btn xs" onClick={copyToken}>
                    {copied === "token" ? "Copied" : "Copy"}
                  </button>
                </div>
                {state.tokenStored === "plain" && (
                  <p className="small muted">
                    Secure storage isn't available, so tokens are in a plain file only your user can read.
                  </p>
                )}
                {confirmingRegenerate ? (
                  <div className="confirm-row">
                    <p className="small muted">
                      Replace the shared token? The old token stops working right away. Named tokens keep working.
                    </p>
                    <div className="confirm-actions">
                      <button type="button" className="btn xs" onClick={() => setConfirmingRegenerate(false)}>
                        Cancel
                      </button>
                      <button type="button" className="btn xs" onClick={() => void regenerate()}>
                        Replace token
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn xs" onClick={() => setConfirmingRegenerate(true)}>
                    Regenerate
                  </button>
                )}
              </section>

              <section className="panel-section">
                <div className="section-label">
                  <span>Named tokens</span>
                  <span className="label-extra">{namedTokens.length}</span>
                </div>
                {createdToken !== undefined && (
                  <div className="token-reveal">
                    <span className="small">
                      New token <strong className="code">{createdToken.name}</strong>. Copy it now.
                    </span>
                    <div className="token-row">
                      <code className="code token-value">{createdToken.token}</code>
                      <button
                        type="button"
                        className="btn xs"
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
                              <p className="small muted">Revoke {entry.name}? Scripts using it stop working right away.</p>
                              <div className="confirm-actions">
                                <button
                                  type="button"
                                  className="btn xs"
                                  onClick={() => setConfirmingRevokeId(undefined)}
                                >
                                  Cancel
                                </button>
                                <button type="button" className="btn xs" onClick={() => void revokeNamed(entry.id)}>
                                  Revoke token
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="compact-actions">
                              <button
                                type="button"
                                className="btn xs"
                                aria-pressed={shownNamedId === entry.id}
                                onClick={() => toggleNamed(entry.id)}
                              >
                                {shownNamedId === entry.id ? "Hide" : "Show"}
                              </button>
                              <button type="button" className="btn xs" onClick={() => copyNamed(entry.id)}>
                                {copied === `named-${entry.id}` ? "Copied" : "Copy"}
                              </button>
                              <button type="button" className="btn xs" onClick={() => setConfirmingRevokeId(entry.id)}>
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
                    className="btn xs"
                    disabled={creating || newName.trim() === ""}
                    onClick={() => void createNamed()}
                  >
                    {creating ? "Adding" : "Add token"}
                  </button>
                </div>
                {createError !== undefined && <p className="small error-text">{createError}</p>}
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
