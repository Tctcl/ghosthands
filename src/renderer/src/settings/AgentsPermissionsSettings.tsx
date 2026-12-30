import { usageText } from "../../../shared/tokens.js";
import { useCallback, useEffect, useState } from "react";
import type {
  AgentCapability,
  AgentsState,
  NamedToken,
  NamedTokenInfo,
  PersistentPermission,
} from "../../../shared/agents.js";
import { LEVEL_LABELS, policyFor } from "../../../shared/levels.js";
import { deviceColorValue } from "../../../shared/looks.js";
import { AgentClients } from "../AgentClients";
import { McpServerSection, capabilityWords, presenceText } from "../AgentSections";
import { LevelControl, AgentControlDetails, OwnPhoneControl, AgentPauseButton, StoredAgentControls } from "../agentcontrols";
import { Icon } from "../Icons";
import { OwnBrowsersCard } from "../OwnBrowsersCard";
import { SavedBrowserSessionsCard, ScriptApiSettings } from "../SettingsPanels";
import type { AgentsView } from "../useAgents";
import { DeviceIconGlyph } from "./DeviceIcon";
import { HelpersYoloSetting } from "./HelpersYoloSetting";
import type { DeviceLooksView } from "./useDeviceLooks";

const CAPABILITY_ORDER: readonly AgentCapability[] = [
  "view",
  "control",
  "clipboard",
  "notifications",
  "files",
  "front_camera",
  "back_camera",
  "mic",
  "device_audio",
  "rescue",
  "admin",
];

function capabilityLabel(capability: AgentCapability): string {
  switch (capability) {
    case "view":
      return "See screen";
    case "control":
      return "Control";
    case "clipboard":
      return "Clipboard";
    case "notifications":
      return "Notifications";
    case "files":
      return "Files";
    case "front_camera":
      return "Front camera";
    case "back_camera":
      return "Back camera";
    case "mic":
      return "Microphone";
    case "device_audio":
      return "Device audio";
    case "rescue":
      return "Rescue";
    case "admin":
      return "Token admin";
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function maskedToken(suffix: string | undefined): string {
  if (suffix === undefined || suffix === "") return `gh_${"•".repeat(43)}`;
  return `gh_${"•".repeat(39)}${suffix}`;
}

function tokenSuffix(token: string): string {
  return token.slice(-4);
}

function AgentPermissionsBlock({
  agentName,
  permissions,
  looks,
  onRevokeCapability,
}: {
  agentName: string;
  permissions: readonly PersistentPermission[];
  looks: DeviceLooksView;
  onRevokeCapability: (agentName: string, capability: AgentCapability) => void;
}) {
  const grants = permissions.filter((grant) => grant.agentName === agentName);
  const devices: { readonly serial: string; readonly deviceName: string }[] = [];
  const seenSerials = new Set<string>();
  for (const grant of grants) {
    if (seenSerials.has(grant.serial)) continue;
    seenSerials.add(grant.serial);
    devices.push({ serial: grant.serial, deviceName: grant.deviceName });
  }
  const capabilities = CAPABILITY_ORDER.filter((capability) =>
    grants.some((grant) => grant.capability === capability),
  );

  return (
    <>
      <div className="agent-field">
        <span className="label">Allowed devices</span>
        {devices.length === 0 ? (
          <span className="small muted">No saved devices. Ghosthands asks on first use.</span>
        ) : (
          <div className="agent-chips">
            {devices.map((device) => {
              const look = looks.looks[device.serial];
              return (
                <span key={device.serial} className="agent-device-chip">
                  {look !== undefined && (
                    <span
                      className="agent-device-glyph"
                      style={{ color: deviceColorValue(look.color) }}
                      aria-hidden="true"
                    >
                      <DeviceIconGlyph icon={look.icon} size="sm" />
                    </span>
                  )}
                  {look?.nickname ?? device.deviceName}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div className="agent-field">
        <span className="label">Allowed capabilities</span>
        {capabilities.length === 0 ? (
          <span className="small muted">Ghosthands asks on first use.</span>
        ) : (
          <div className="agent-chips">
            {capabilities.map((capability) => (
              <button
                key={capability}
                type="button"
                className="agent-cap-toggle"
                aria-pressed="true"
                title={`${capabilityWords(capability)}. Click to ask again next time.`}
                onClick={() => onRevokeCapability(agentName, capability)}
              >
                <Icon name="check" size="xs" />
                {capabilityLabel(capability)}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function AgentsPermissionsSettings({
  agents,
  now,
  looks,
}: {
  agents: AgentsView;
  now: number;
  looks: DeviceLooksView;
}) {
  const state: AgentsState | undefined = agents.state;
  const namedTokens = state?.namedTokens ?? [];
  const permissions = state?.permissions ?? [];
  const connected = state?.connected ?? [];
  const tokenKey = namedTokens.map((token) => token.id).join(",");

  const [suffixes, setSuffixes] = useState<Readonly<Record<string, string>>>({});
  const [sharedSuffix, setSharedSuffix] = useState<string>();
  const [sharedToken, setSharedToken] = useState<string>();
  const [sharedShown, setSharedShown] = useState(false);
  const [confirmingShared, setConfirmingShared] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [createdToken, setCreatedToken] = useState<NamedToken>();
  const [confirmingRegenerateId, setConfirmingRegenerateId] = useState<string>();
  const [busyId, setBusyId] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [helpersYoloBusy, setHelpersYoloBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.agentsToken().then(
      (token) => {
        if (!cancelled && token !== undefined) setSharedSuffix(tokenSuffix(token));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (tokenKey === "") return;
    let cancelled = false;
    void window.ghosthands.namedTokens().then(
      (list) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const token of list) next[token.id] = tokenSuffix(token.token);
        setSuffixes(next);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [tokenKey]);

  const copy = useCallback(async (key: string, text: string): Promise<void> => {
    try {
      await window.ghosthands.copyText(text);
      setCopied(key);
    } catch (cause) {
      setActionError(errorText(cause));
    }
  }, []);

  const setHelpersInYolo = async (on: boolean): Promise<void> => {
    if (helpersYoloBusy) return;
    setHelpersYoloBusy(true);
    setActionError(undefined);
    setMessage(undefined);
    try {
      await window.ghosthands.setHelpersInYolo(on);
      setMessage(on ? "Agents in YOLO may now use helpers they write." : "Helpers allowed by YOLO wait for your OK again.");
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setHelpersYoloBusy(false);
    }
  };

  const copyNamed = async (id: string): Promise<void> => {
    try {
      const list = await window.ghosthands.namedTokens();
      const token = list.find((entry) => entry.id === id);
      if (token !== undefined) await copy(`named-${id}`, token.token);
    } catch (cause) {
      setActionError(errorText(cause));
    }
  };

  const loadSharedToken = async (): Promise<string | undefined> => {
    if (sharedToken !== undefined) return sharedToken;
    const value = await window.ghosthands.agentsToken();
    if (value !== undefined) {
      setSharedToken(value);
      setSharedSuffix(tokenSuffix(value));
    }
    return value;
  };

  const toggleShared = (): void => {
    if (sharedShown) {
      setSharedShown(false);
      return;
    }
    void loadSharedToken().then((value) => {
      if (value !== undefined) setSharedShown(true);
    });
  };

  const copyShared = (): void => {
    void loadSharedToken().then((value) => {
      if (value !== undefined) void copy("shared", value);
    });
  };

  const regenerateShared = async (): Promise<void> => {
    setActionError(undefined);
    setMessage(undefined);
    try {
      await window.ghosthands.regenerateToken();
      setSharedToken(undefined);
      setSharedShown(false);
      setConfirmingShared(false);
      setCopied(undefined);
      const fresh = await window.ghosthands.agentsToken();
      if (fresh !== undefined) {
        setSharedSuffix(tokenSuffix(fresh));
        setMessage("Replaced the shared token. The old token stops working right away.");
      }
    } catch (cause) {
      setActionError(errorText(cause));
    }
  };

  const createAgent = async (): Promise<void> => {
    if (newName.trim() === "" || creating) return;
    setCreating(true);
    setCreateError(undefined);
    setActionError(undefined);
    setMessage(undefined);
    try {
      const result = await window.ghosthands.createNamedToken(newName);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setSuffixes((current) => ({ ...current, [result.token.id]: tokenSuffix(result.token.token) }));
      setCreatedToken(result.token);
      setNewName("");
      setAdding(false);
      setCopied(undefined);
    } catch (cause) {
      setCreateError(errorText(cause));
    } finally {
      setCreating(false);
    }
  };

  const regenerateNamed = async (token: NamedTokenInfo): Promise<void> => {
    if (busyId !== undefined) return;
    setBusyId(token.id);
    setActionError(undefined);
    setMessage(undefined);
    try {
      const result = await window.ghosthands.regenerateNamedToken(token.id);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setSuffixes((current) => ({ ...current, [result.token.id]: tokenSuffix(result.token.token) }));
      setCreatedToken(result.token);
      setConfirmingRegenerateId(undefined);
      setCopied(undefined);
      setMessage(`Replaced the token for ${token.name}. Copy the new token now.`);
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyId(undefined);
    }
  };

  const removeAgent = async (token: NamedTokenInfo): Promise<void> => {
    if (busyId !== undefined) return;
    setBusyId(token.id);
    setActionError(undefined);
    setMessage(undefined);
    try {
      await window.ghosthands.revokeNamedToken(token.id);
      setSuffixes((current) => {
        const next = { ...current };
        delete next[token.id];
        return next;
      });
      if (createdToken?.id === token.id) setCreatedToken(undefined);
      setMessage(`Removed ${token.name}. Its token stops working right away.`);
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyId(undefined);
    }
  };

  const revokeCapability = async (agentName: string, capability: AgentCapability): Promise<void> => {
    setActionError(undefined);
    try {
      const grants = permissions.filter(
        (grant) => grant.agentName === agentName && grant.capability === capability,
      );
      for (const grant of grants) {
        await window.ghosthands.revokePermission(grant.id);
      }
    } catch (cause) {
      setActionError(errorText(cause));
    }
  };

  const sharedLive = connected.filter((agent) => agent.verified !== true);
  const namedTokenIds = new Set(namedTokens.map((token) => token.id));

  return (
    <div className="settings-section agents-settings">
      <div className="settings-action-row">
        <p className="small muted">
          Agents connect over MCP with their own token. Under Questions you choose how often each token's agents
          ask.
        </p>
        <button
          type="button"
          className="btn sm primary"
          aria-expanded={adding}
          onClick={() => {
            setAdding((current) => !current);
            setCreateError(undefined);
          }}
        >
          <Icon name="key" size="sm" /> Add outside agent
        </button>
      </div>

      <OwnBrowsersCard />
      <SavedBrowserSessionsCard />

      {adding && (
        <div className="settings-card agent-add-card">
          <h3 className="label">Add outside agent</h3>
          <p className="small muted">
            Give the agent a name, such as claude-code. Ghosthands creates a token for it and shows the token once.
          </p>
          <div className="name-form">
            <input
              className="panel-input"
              type="text"
              value={newName}
              placeholder="Name, such as claude-code"
              aria-label="New agent name"
              maxLength={64}
              disabled={creating}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void createAgent();
                }
              }}
            />
            <button
              type="button"
              className="btn sm primary"
              disabled={creating || newName.trim() === ""}
              onClick={() => void createAgent()}
            >
              {creating ? "Adding" : "Create token"}
            </button>
            <button type="button" className="btn sm" disabled={creating} onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
          {createError !== undefined && (
            <p className="small error-text" role="alert">
              {createError}
            </p>
          )}
        </div>
      )}

      {createdToken !== undefined && (
        <div className="settings-card token-reveal agent-token-reveal">
          <p className="small">
            New token for <strong className="code">{createdToken.name}</strong>. Copy it now. It is not shown again after
            you close settings.
          </p>
          <div className="token-row">
            <code className="code token-value">{createdToken.token}</code>
            <button
              type="button"
              className="btn xs"
              onClick={() => void copy(`created-${createdToken.id}`, createdToken.token)}
            >
              {copied === `created-${createdToken.id}` ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="token-row">
            <code className="code token-value">{`http://127.0.0.1:${state?.port ?? 47110}/mcp`}</code>
            <button
              type="button"
              className="btn xs"
              onClick={() =>
                void copy("mcp-url", `http://127.0.0.1:${state?.port ?? 47110}/mcp`)
              }
            >
              {copied === "mcp-url" ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="small muted">
            Send it as <code className="code">Authorization: Bearer …</code> to the MCP server.
          </p>
          <div className="look-editor-actions">
            <button type="button" className="btn xs" onClick={() => setCreatedToken(undefined)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {message !== undefined && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
      {actionError !== undefined && (
        <p className="small error-text" role="alert">
          {actionError}
        </p>
      )}
      {looks.error !== undefined && (
        <p className="small error-text" role="alert">
          {looks.error}
        </p>
      )}

      <ul className="agent-cards">
        <li className="agent-card agent-card-shared">
          <div className="agent-card-head">
            <span className="agent-dot" style={{ background: "var(--ecto)" }} aria-hidden="true" />
            <span className="agent-card-name">Shared token</span>
            <span className="agent-tag">MCP</span>
            <span className="agent-card-status">
              {state === undefined ? "Reading" : state.listening ? "Listening" : "Stopped"}
            </span>
          </div>
          <div className="agent-field">
            <span className="label">Token</span>
            <div className="token-row">
              <code className="code token-value">
                {sharedShown && sharedToken !== undefined ? sharedToken : maskedToken(sharedSuffix)}
              </code>
              <button type="button" className="btn xs" aria-pressed={sharedShown} onClick={toggleShared}>
                {sharedShown ? "Hide" : "Show"}
              </button>
              <button type="button" className="btn xs" onClick={copyShared}>
                {copied === "shared" ? "Copied" : "Copy"}
              </button>
              <button type="button" className="btn xs" onClick={() => setConfirmingShared(true)}>
                Regenerate
              </button>
            </div>
            {confirmingShared ? (
              <div className="confirm-row">
                <p className="small muted">
                  Replace the shared token? The old token stops working right away. Named tokens keep working.
                </p>
                <div className="confirm-actions">
                  <button type="button" className="btn xs" onClick={() => setConfirmingShared(false)}>
                    Cancel
                  </button>
                  <button type="button" className="btn xs" onClick={() => void regenerateShared()}>
                    Replace token
                  </button>
                </div>
              </div>
            ) : null}
            {state?.tokenStored === "plain" && (
              <p className="small muted">
                Secure storage isn't available, so tokens are in a plain file only your user can read.
              </p>
            )}
            <p className="small muted">
              Agents that use this token choose their own names and appear as live cards below. For a fixed name and
              colour, add an outside agent.
            </p>
          </div>
          <LevelControl name={null} levels={state?.levels} />
        </li>

        {namedTokens.map((token) => {
          const isBusy = busyId === token.id;
          const status = presenceText(token.name, agents.activity, now);
          const liveAgent = connected.find((candidate) => candidate.nickname === token.name);
          return (
            <li key={token.id} className="agent-card">
              <div className="agent-card-head">
                <span
                  className="agent-dot"
                  style={{ background: `var(--agent-${token.slot})` }}
                  aria-hidden="true"
                />
                <span className="agent-card-name">{token.name}</span>
                <span className="agent-tag">Outside MCP</span>
                {liveAgent?.paused === true && <span className="chip ac-paused-chip">Paused</span>}
                <span className="agent-card-status">{status}</span>
                {liveAgent?.usage !== undefined && <span className="agent-card-status" title="Estimated. The agent's own thinking isn't in it.">{usageText(liveAgent.usage)}</span>}
                <button
                  type="button"
                  className="btn link-muted"
                  disabled={isBusy}
                  onClick={() => void removeAgent(token)}
                >
                  Remove agent
                </button>
              </div>
              <div className="agent-field">
                <span className="label">Token</span>
                <div className="token-row">
                  <code className="code token-value">{maskedToken(suffixes[token.id])}</code>
                  <button
                    type="button"
                    className="btn xs"
                    disabled={isBusy}
                    onClick={() => void copyNamed(token.id)}
                  >
                    {copied === `named-${token.id}` ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    className="btn xs"
                    disabled={isBusy}
                    aria-expanded={confirmingRegenerateId === token.id}
                    onClick={() =>
                      setConfirmingRegenerateId(confirmingRegenerateId === token.id ? undefined : token.id)
                    }
                  >
                    Regenerate
                  </button>
                </div>
                {confirmingRegenerateId === token.id ? (
                  <div className="confirm-row">
                    <p className="small muted">
                      Replace the token for {token.name}? The old token stops working right away.
                    </p>
                    <div className="confirm-actions">
                      <button
                        type="button"
                        className="btn xs"
                        disabled={isBusy}
                        onClick={() => setConfirmingRegenerateId(undefined)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={isBusy}
                        onClick={() => void regenerateNamed(token)}
                      >
                        {isBusy ? "Replacing" : "Replace token"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
              <LevelControl name={token.name} levels={state?.levels} />
              <OwnPhoneControl agent={token.name} given={state?.givenPhones ?? []} />
              {liveAgent !== undefined && state !== undefined && (
                <div className="ac-agent-card-controls">
                  <AgentPauseButton nickname={liveAgent.nickname} paused={liveAgent.paused === true} />
                  <AgentControlDetails
                    state={state}
                    nickname={liveAgent.nickname}
                    phones={liveAgent.phones ?? null}
                    connected
                  />
                </div>
              )}
              {liveAgent === undefined && policyFor(state?.levels, token.name).level === "ask" && (
                <AgentPermissionsBlock
                  agentName={token.name}
                  permissions={permissions}
                  looks={looks}
                  onRevokeCapability={(agentName, capability) => void revokeCapability(agentName, capability)}
                />
              )}
            </li>
          );
        })}

        {sharedLive.map((agent) => (
          <li key={`live-${agent.nickname}`} className="agent-card">
            <div className="agent-card-head">
              <span
                className="agent-dot"
                style={{ background: `var(--agent-${agent.slot})` }}
                aria-hidden="true"
              />
              <span className="agent-card-name">{agent.nickname}</span>
              <span className="agent-tag">Connected MCP</span>
              {agent.level !== undefined && <span className="chip">{LEVEL_LABELS[agent.level]}</span>}
              {agent.paused === true && <span className="chip ac-paused-chip">Paused</span>}
              <span className="agent-card-status">{presenceText(agent.nickname, agents.activity, now)}</span>
              {agent.usage !== undefined && <span className="agent-card-status" title="Estimated. The agent's own thinking isn't in it.">{usageText(agent.usage)}</span>}
            </div>
            {state !== undefined && (
              <div className="ac-agent-card-controls">
                <AgentPauseButton nickname={agent.nickname} paused={agent.paused === true} />
                <AgentControlDetails
                  state={state}
                  nickname={agent.nickname}
                  phones={agent.phones ?? null}
                  connected
                />
              </div>
            )}
          </li>
        ))}
      </ul>

      {namedTokens.length === 0 && sharedLive.length === 0 && (
        <p className="small muted">
          No agents yet. Use Add outside agent to create a token for an MCP client.
        </p>
      )}

      {state !== undefined && <StoredAgentControls state={state} />}

      <div className="settings-always-ask" role="note">
        <Icon name="shield" size="sm" />
        <span>Pairing or connecting a new device and reading or changing tokens ask at every level.</span>
      </div>

      <p className="small muted">
        Tokens are masked here. Regenerate a token to revoke the old one. Allowed capabilities show saved Always allow
        grants; click one to ask again next time.
      </p>

      <details className="settings-card settings-disclosure">
        <summary>
          <h3 className="label">MCP server and supported clients</h3>
        </summary>
        <McpServerSection state={state} />
        <AgentClients />
      </details>

      <details className="settings-card settings-disclosure">
        <summary>
          <h3 className="label">Script API and SDKs</h3>
        </summary>
        <ScriptApiSettings port={state?.port} />
      </details>

      <HelpersYoloSetting
        checked={state?.levels?.helpersInYolo === true}
        disabled={state === undefined || helpersYoloBusy}
        onChange={(on) => void setHelpersInYolo(on)}
      />

      <div className="settings-card">
        <h3 className="label">Permission model</h3>
        <p className="small muted">
          At the level Ask, Ghosthands asks per agent, per device and per capability. Scripts follow the level of their
          token. Every action is shown in the activity list.{" "}
          {namedTokenIds.size === 0 ? "Named tokens appear here once you add one." : ""}
        </p>
      </div>
    </div>
  );
}
