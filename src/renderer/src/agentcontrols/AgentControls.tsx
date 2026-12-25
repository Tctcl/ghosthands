import { useEffect, useState } from "react";
import type {
  AgentCapability,
  AgentControl,
  AgentPermission,
  AgentsState,
  ConnectedAgent,
  GivenPhone,
} from "../../../shared/agents.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import { controlCandidates, inactiveAgentControls, permissionScopeLabel } from "./model";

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
    case "notifications":
      return "notifications";
    case "files":
      return "files";
    case "rescue":
      return "rescue tools";
    case "admin":
      return "token admin";
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function AgentPauseButton({
  nickname,
  paused,
}: {
  nickname: string;
  paused: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const toggle = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.setAgentPaused(nickname, !paused);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className={`btn xs ac-pause${paused ? " active" : ""}`}
        aria-pressed={paused}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {paused ? "Resume" : "Pause"}
      </button>
      {error !== undefined && (
        <span className="small error-text ac-inline-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

function useDevices(open: boolean): {
  readonly devices: readonly Device[];
  readonly error: string | undefined;
} {
  const [devices, setDevices] = useState<readonly Device[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    void window.ghosthands.listDevices().then(
      (result) => {
        if (!active) return;
        if (result.ok) setDevices(result.devices);
        else setError(result.error);
      },
      (cause: unknown) => {
        if (active) setError(errorText(cause));
      },
    );
    return () => {
      active = false;
    };
  }, [open]);
  return { devices, error };
}

/** Gives one phone to a named agent. It works there without asking and stays off all others. */
export function OwnPhoneControl({ agent, given }: { agent: string; given: readonly GivenPhone[] }) {
  const { devices, error: devicesError } = useDevices(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const own = given.filter((phone) => phone.agent === agent);
  const deviceOf = (phone: GivenPhone): Device | undefined => devices.find((device) => phone.serials.includes(device.serial));
  const away = own.filter((phone) => deviceOf(phone) === undefined);
  const free = devices.filter((device) => !given.some((phone) => phone.serials.includes(device.serial)));

  const change = async (serial: string, to: string | null): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.givePhone(serial, to);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="agent-field ac-own-phone">
      <span className="label">Phone of its own</span>
      {own.map((phone) => {
        const device = deviceOf(phone);
        const serial = device?.serial ?? phone.serials[0] ?? "";
        return (
          <div key={phone.serials.join()} className="ac-choice-row">
            <span>{device === undefined ? "Not connected" : displayName(device)}</span>
            <button type="button" className="btn xs" disabled={busy} onClick={() => void change(serial, null)}>
              Take back
            </button>
          </div>
        );
      })}
      {own.length === 0 && free.length > 0 && (
        <div className="ac-choice-row">
          {free.map((device) => (
            <button key={device.serial} type="button" className="btn xs" disabled={busy} onClick={() => void change(device.serial, agent)}>
              Give it {displayName(device)}
            </button>
          ))}
        </div>
      )}
      <p className="small muted">
        {own.length === 0
          ? free.length === 0
            ? "Connect a spare phone or start an emulator to give this agent one."
            : "It may then see and control that phone without asking, and use no other. Don't give away a phone with private things on it."
          : `It sees and controls this phone without asking, and no other. Camera, sound, notifications, files and clipboard still ask.${away.length > 0 ? " It works again once the phone is connected." : ""}`}
      </p>
      {(error ?? devicesError) !== undefined && (
        <p className="small error-text" role="alert">
          {error ?? devicesError}
        </p>
      )}
    </div>
  );
}

function PhoneLimitControl({
  nickname,
  phones,
}: {
  nickname: string;
  phones: readonly string[] | null;
}) {
  const { devices, error: devicesError } = useDevices(true);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();

  const apply = async (next: readonly string[] | null): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setActionError(undefined);
    try {
      await window.ghosthands.setAgentPhones(nickname, next);
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const all = phones === null;
  const chosen = phones ?? [];
  const serials: string[] = [];
  for (const device of devices) if (!serials.includes(device.serial)) serials.push(device.serial);
  for (const serial of chosen) if (!serials.includes(serial)) serials.push(serial);
  const labelFor = (serial: string): string => {
    const device = devices.find((entry) => entry.serial === serial);
    if (device === undefined) return serial;
    const name = displayName(device);
    const state = isReady(device) ? "" : ` · ${device.state}`;
    return name === serial ? `${serial}${state}` : `${name} (${serial})${state}`;
  };

  const chooseChosen = (): void => {
    const initial = serials.length > 0 ? serials : [];
    void apply(initial);
  };

  const toggleSerial = (serial: string): void => {
    const next = chosen.includes(serial) ? chosen.filter((item) => item !== serial) : [...chosen, serial];
    void apply(next);
  };

  return (
    <div className="ac-field">
      <span className="label">Phones</span>
      <div className="ac-choice-row" role="radiogroup" aria-label={`Phones for ${nickname}`}>
        <label className="ac-choice">
          <input type="radio" name={`phones-${nickname}`} checked={all} disabled={busy} onChange={() => void apply(null)} />
          <span>All phones</span>
        </label>
        <label className="ac-choice">
          <input
            type="radio"
            name={`phones-${nickname}`}
            checked={!all}
            disabled={busy}
            onChange={() => {
              if (!all) return;
              chooseChosen();
            }}
          />
          <span>Chosen phones</span>
        </label>
      </div>
      {!all && (
        <div className="ac-phone-list">
          {serials.length === 0 ? (
            <p className="small muted">No phones found yet. Connect a phone, then pick it here.</p>
          ) : (
            serials.map((serial) => (
              <label key={serial} className="ac-choice">
                <input
                  type="checkbox"
                  checked={chosen.includes(serial)}
                  disabled={busy}
                  onChange={() => toggleSerial(serial)}
                />
                <span>{labelFor(serial)}</span>
              </label>
            ))
          )}
          {chosen.length === 0 && (
            <p className="small muted">No phones chosen. This agent can't use any phone.</p>
          )}
        </div>
      )}
      {devicesError !== undefined && (
        <p className="small error-text" role="alert">
          {devicesError}
        </p>
      )}
      {actionError !== undefined && (
        <p className="small error-text" role="alert">
          {actionError}
        </p>
      )}
    </div>
  );
}

function AgentPermissionsList({
  permissions,
}: {
  permissions: readonly AgentPermission[];
}) {
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState<string>();

  const remove = async (permission: AgentPermission): Promise<void> => {
    const key = `${permission.serial}:${permission.capability}:${permission.scope}:${permission.id ?? ""}`;
    if (removing !== undefined) return;
    setRemoving(key);
    setError(undefined);
    try {
      await window.ghosthands.removeAgentPermission({
        agentName: permission.agentName,
        serial: permission.serial,
        capability: permission.capability,
        scope: permission.scope,
        ...(permission.id === undefined ? {} : { id: permission.id }),
      });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setRemoving(undefined);
    }
  };

  if (permissions.length === 0) {
    return (
      <div className="ac-field">
        <span className="label">Permissions</span>
        <p className="small muted">No permissions remembered yet. Ghosthands asks on first use.</p>
      </div>
    );
  }
  return (
    <div className="ac-field">
      <span className="label">Permissions</span>
      <ul className="ac-permission-list">
        {permissions.map((permission) => {
          const key = `${permission.serial}:${permission.capability}:${permission.scope}:${permission.id ?? ""}`;
          return (
            <li key={key} className="ac-permission-row">
              <span className="ac-permission-copy">
                <span>
                  {capabilityWords(permission.capability)} on {permission.deviceName}
                </span>
                <span className={`ac-scope ac-scope-${permission.scope}`}>
                  {permissionScopeLabel(permission.scope)}
                </span>
              </span>
              <button
                type="button"
                className="btn xs"
                disabled={removing === key}
                onClick={() => void remove(permission)}
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function DisconnectControl({ nickname }: { nickname: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const disconnect = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.disconnectAgent(nickname);
      setConfirming(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ac-field ac-disconnect">
      <span className="label">Disconnect</span>
      <p className="small muted">
        Ends this session, its open requests and questions, and forgets its session permissions. It can connect
        again with the same token.
      </p>
      {confirming ? (
        <div className="confirm-row">
          <p className="small muted">Disconnect {nickname}? It can connect again with the same token.</p>
          <div className="confirm-actions">
            <button type="button" className="btn xs" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button type="button" className="btn xs danger" disabled={busy} onClick={() => void disconnect()}>
              {busy ? "Disconnecting" : "Disconnect"}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button type="button" className="btn xs" onClick={() => setConfirming(true)}>
            Disconnect
          </button>
        </div>
      )}
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function AgentControlDetails({
  state,
  nickname,
  phones,
  connected,
}: {
  state: AgentsState;
  nickname: string;
  phones: readonly string[] | null;
  connected: boolean;
}) {
  const permissions = (state.agentPermissions ?? []).filter((permission) => permission.agentName === nickname);
  return (
    <details className="ac-details">
      <summary className="ac-summary">
        {connected ? "Phones, permissions and disconnect" : "Phones"}
      </summary>
      <div className="ac-details-body">
        {!connected && <p className="small muted">Not connected now. These controls apply when it connects again.</p>}
        <PhoneLimitControl nickname={nickname} phones={phones} />
        {connected && <AgentPermissionsList permissions={permissions} />}
        {connected && <DisconnectControl nickname={nickname} />}
      </div>
    </details>
  );
}

/** Pause / Resume button and details for one connected agent in the agents list. */
export function ConnectedAgentControls({
  state,
  agent,
}: {
  state: AgentsState;
  agent: ConnectedAgent;
}) {
  const paused = agent.paused === true;
  return (
    <div className="ac-controls">
      <AgentPauseButton nickname={agent.nickname} paused={paused} />
      <AgentControlDetails
        state={state}
        nickname={agent.nickname}
        phones={agent.phones ?? null}
        connected
      />
    </div>
  );
}

/** Paused or limited agents that are not connected now, with controls to undo them. */
export function StoredAgentControls({ state }: { state: AgentsState }) {
  const connected = state.connected ?? [];
  const inactive = inactiveAgentControls(state.agentControls ?? [], connected);
  if (inactive.length === 0) return null;
  return (
    <div className="ac-stored">
      <div className="section-label">
        <span>Paused or limited agents not connected</span>
        <span className="label-extra">{inactive.length}</span>
      </div>
      <ul className="agent-list">
        {inactive.map((control) => (
          <StoredAgentControlRow key={control.nickname} state={state} control={control} />
        ))}
      </ul>
    </div>
  );
}

function StoredAgentControlRow({ state, control }: { state: AgentsState; control: AgentControl }) {
  const connectedNames = (state.connected ?? []).map((agent) => agent.nickname);
  const inherited = controlCandidates(control.nickname).some(
    (candidate) => candidate !== control.nickname && connectedNames.includes(candidate),
  );
  return (
    <li className="agent-row ac-stored-row">
      <span className="ac-stored-copy">
        <span className="agent-name code">{control.nickname}</span>
        <span className="ac-badges">
          {control.paused && <span className="chip ac-paused-chip">Paused</span>}
          {control.phones !== null && (
            <span className="chip">{control.phones.length === 0 ? "No phones" : `${control.phones.length} chosen phone${control.phones.length === 1 ? "" : "s"}`}</span>
          )}
          {inherited && <span className="chip">Also inherited</span>}
        </span>
      </span>
      <AgentPauseButton nickname={control.nickname} paused={control.paused} />
      <AgentControlDetails
        state={state}
        nickname={control.nickname}
        phones={control.phones}
        connected={false}
      />
    </li>
  );
}
