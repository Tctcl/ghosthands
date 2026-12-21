import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import type { ClientInfo } from "../../shared/api.js";
import type { Device } from "../../shared/devices.js";
import type { DeviceHealth } from "../../shared/health.js";
import { AdbSetup } from "./AdbSetup";
import { ConfigureDialog } from "./ConfigureDialog";
import { ConnectionDialog } from "./ConnectionDialog";
import { FIRST_RUN_TEXT } from "./disclosure";
import { Icon } from "./Icons";
import type { LayoutAction, LayoutState } from "./layout";
import { SETTINGS_PAGES, type SettingsPageId } from "./settingsPages";
import type { AgentsView } from "./useAgents";

const MASKED_TOKEN = `gh_${"•".repeat(43)}`;

const DOCS_URL = "https://tctcl.de/apps/ghosthands/";
const CAMERA_DOCS_URL = "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/";

function TrapDialog({
  children,
  titleId,
  onClose,
}: {
  children: ReactNode;
  titleId: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusable = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
        ),
      ).filter((element) => element.offsetParent !== null);
    const first = focusable()[0];
    if (first !== undefined) first.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const current = document.activeElement;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (firstItem === undefined || lastItem === undefined) return;
      if (event.shiftKey && current === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && current === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    dialog.addEventListener("keydown", onKeyDown);
    return () => dialog.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {children}
      </div>
    </div>
  );
}

function AgentsSettings({ agents }: { agents: AgentsView }) {
  const state = agents.state;
  const [token, setToken] = useState<string>();
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<string>();
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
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

  return (
    <div className="settings-section">
      <p className="body muted">The MCP server for agents, its shared token and who is connected.</p>
      {state === undefined ? (
        <p className="small muted">Reading the MCP server state.</p>
      ) : (
        <>
          <div className="settings-card">
            <div className="settings-card-head">
              <h3 className="label">MCP server</h3>
              <span className="small muted">
                <span className={`dot ${state.listening ? "ready" : "warn"}`} /> {state.listening ? "Listening" : "Stopped"}
              </span>
            </div>
            <div className="token-row">
              <code className="code token-value">{url ?? "Not running"}</code>
              {url !== undefined && (
                <button type="button" className="btn xs" onClick={() => copy("url", url)}>
                  {copied === "url" ? "Copied" : "Copy"}
                </button>
              )}
            </div>
            <p className="small muted">Port {state.port}. Local connections only, on 127.0.0.1.</p>
            {!state.listening && state.error !== undefined && (
              <p className="notice small">
                <strong>Agents can't connect.</strong> {state.error}
              </p>
            )}
          </div>

          <div className="settings-card">
            <div className="settings-card-head">
              <h3 className="label">Shared token</h3>
              <span className="small muted">{state.connected.length} connected</span>
            </div>
            <div className="token-row">
              <code className="code token-value">{shown && token !== undefined ? token : MASKED_TOKEN}</code>
              <button
                type="button"
                className="btn xs"
                aria-pressed={shown}
                onClick={() => {
                  if (shown) {
                    setShown(false);
                    return;
                  }
                  void loadToken().then((value) => {
                    if (value !== undefined) setShown(true);
                  });
                }}
              >
                {shown ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                className="btn xs"
                onClick={() => {
                  void loadToken().then((value) => {
                    if (value !== undefined) copy("token", value);
                  });
                }}
              >
                {copied === "token" ? "Copied" : "Copy"}
              </button>
            </div>
            {state.tokenStored === "plain" && (
              <p className="small muted">
                Secure storage isn't available on this computer, so tokens are saved in a plain file that only your user can
                read.
              </p>
            )}
            {confirmRegenerate ? (
              <div className="confirm-row">
                <p className="small muted">
                  Replace the shared token? The old token stops working right away, so every agent using it needs the new one.
                  Named tokens keep working.
                </p>
                <div className="confirm-actions">
                  <button type="button" className="btn xs" onClick={() => setConfirmRegenerate(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() => {
                      void window.ghosthands.regenerateToken().then(() => {
                        setToken(undefined);
                        setShown(false);
                        setCopied(undefined);
                        setConfirmRegenerate(false);
                      });
                    }}
                  >
                    Replace token
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn xs" onClick={() => setConfirmRegenerate(true)}>
                Regenerate token
              </button>
            )}
          </div>

          <div className="settings-card">
            <h3 className="label">Connected agents</h3>
            {state.connected.length === 0 ? (
              <p className="small muted">No agents connected. Add one from the Agents mode panel or Configure agents.</p>
            ) : (
              <ul className="agent-list">
                {state.connected.map((agent, index) => (
                  <li key={`${agent.nickname}-${index}`} className="agent-row">
                    <span className="swatch" style={{ background: `var(--agent-${agent.slot})` }} />
                    <span className="code agent-name">{agent.nickname}</span>
                    {agent.verified === true && <span className="chip">verified</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="small muted">
              Named tokens: {state.namedTokens.length}. Saved permissions: {state.permissions.length}.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function ConfigureSettings() {
  const [clients, setClients] = useState<readonly ClientInfo[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.listClients().then(
      (list) => {
        if (!cancelled) setClients(list);
      },
      (cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  if (error !== undefined) return <p className="small error-text">{error}</p>;
  if (clients === undefined) return <p className="small muted">Looking for MCP clients on this computer.</p>;
  return (
    <ConfigureDialog
      embedded
      clients={clients}
      onApply={(ids) => window.ghosthands.configureClients(ids)}
      onClose={() => undefined}
    />
  );
}

function ScriptApiSettings({ port }: { port: number | undefined }) {
  const endpoint = `http://127.0.0.1:${port ?? 47110}/api/v1`;
  const example = `curl -H "Authorization: Bearer $GHOSTHANDS_TOKEN" \\
  -H "X-Ghosthands-Agent: nightly-check" \\
  ${endpoint}/devices`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="settings-section">
      <p className="body muted">
        A plain HTTP API next to MCP for scripts written by you or an agent. Scripts use the same token and get their own
        name, colour, cursor, permission prompts and activity rows.
      </p>
      <div className="settings-card">
        <h3 className="label">Endpoint</h3>
        <div className="token-row">
          <code className="code token-value">{endpoint}</code>
          <button
            type="button"
            className="btn xs"
            onClick={() => {
              void window.ghosthands.copyText(endpoint).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="small muted">
          Send a bearer token and an <code className="code">X-Ghosthands-Agent</code> header. The OpenAPI file is in{" "}
          <code className="code">docs/api/openapi.yaml</code>.
        </p>
        <pre className="snippet code settings-snippet">{example}</pre>
      </div>
      <div className="settings-card">
        <h3 className="label">SDKs</h3>
        <p className="small">
          TypeScript and Python SDKs live in <code className="code">packages/sdk-ts</code> and{" "}
          <code className="code">packages/sdk-python</code>. They are not published yet. Both take a token as an argument
          or from <code className="code">GHOSTHANDS_TOKEN</code>.
        </p>
      </div>
    </div>
  );
}

function DevicesSettings({
  devices,
  result,
  health,
  onRefreshHealth,
}: {
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  health: readonly DeviceHealth[];
  onRefreshHealth: () => void;
}) {
  return (
    <div className="settings-section">
      <p className="body muted">adb, platform-tools, device health and remembered Wi-Fi devices.</p>
      <div className="settings-card">
        <h3 className="label">adb</h3>
        <AdbSetup error={result?.ok === false ? result.error : undefined} />
      </div>
      <ConnectionDialog
        embedded
        devices={devices}
        result={result}
        health={health}
        onRefresh={onRefreshHealth}
        onClose={() => undefined}
      />
    </div>
  );
}

function AppearanceSettings({
  layout,
  onLayoutAction,
}: {
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
}) {
  return (
    <div className="settings-section">
      <p className="body muted">Theme and motion for this window. Both themes use the same brand tokens.</p>
      <div className="settings-card">
        <h3 className="label">Theme</h3>
        <div className="segmented" role="group" aria-label="Theme">
          <button
            type="button"
            aria-pressed={layout.theme === "dark"}
            onClick={() => onLayoutAction({ type: "set-theme", theme: "dark" })}
          >
            <Icon name="moon" size="sm" /> Dark
          </button>
          <button
            type="button"
            aria-pressed={layout.theme === "light"}
            onClick={() => onLayoutAction({ type: "set-theme", theme: "light" })}
          >
            <Icon name="sun" size="sm" /> Light
          </button>
        </div>
        <p className="small muted">Night is the default. Light uses the same tokens with darker ink on a warm paper ground.</p>
      </div>
      <div className="settings-card">
        <h3 className="label">Motion</h3>
        <div className="segmented" role="group" aria-label="Motion">
          <button
            type="button"
            aria-pressed={layout.motion === "system"}
            onClick={() => onLayoutAction({ type: "set-motion", motion: "system" })}
          >
            Follow system
          </button>
          <button
            type="button"
            aria-pressed={layout.motion === "reduced"}
            onClick={() => onLayoutAction({ type: "set-motion", motion: "reduced" })}
          >
            Reduce motion
          </button>
        </div>
        <p className="small muted">
          Reduced motion keeps cursors in place and removes trails, ripples and non-essential transitions. Your system
          setting is always respected.
        </p>
      </div>
    </div>
  );
}

function AboutSettings() {
  return (
    <div className="settings-section">
      <div className="settings-card about-card">
        <h3 className="heading">Ghosthands</h3>
        <p className="body">Use, automate and play your Android phone from your PC. See every touch.</p>
        <p className="body">{FIRST_RUN_TEXT}</p>
        <p className="small muted">
          Version 0.0.0. Licensed under the MIT License. Fonts: Bricolage Grotesque, Geist and Geist Mono under the SIL
          Open Font License. scrcpy-server is Apache-2.0. See NOTICE for details.
        </p>
        <div className="settings-links">
          <a className="btn sm" href={DOCS_URL} target="_blank" rel="noreferrer">
            Docs <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={CAMERA_DOCS_URL} target="_blank" rel="noreferrer">
            Camera and audio guide <Icon name="external" size="xs" />
          </a>
        </div>
      </div>
      <div className="settings-card">
        <h3 className="label">Keyboard shortcuts</h3>
        <table className="shortcut-table">
          <tbody>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd>
              </th>
              <td>Pause or resume agents, macros and scripts.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd>
              </th>
              <td>Take over the selected device, or release it.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>6</kbd>
              </th>
              <td>Switch mode in tab order.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>B</kbd>
              </th>
              <td>Collapse or expand the sidebar.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>,</kbd>
              </th>
              <td>Open settings.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd>
              </th>
              <td>Open the Connect wizard.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Esc</kbd>
              </th>
              <td>Close a menu or dialog; otherwise it goes to the phone.</td>
            </tr>
          </tbody>
        </table>
        <p className="small muted">
          Arrow keys move within tabs, filters, menus and steps. Pause and Take over work while typing; other shortcuts wait
          for focus to leave a field.
        </p>
      </div>
      <div className="settings-card">
        <h3 className="label">Data and privacy</h3>
        <p className="small muted">
          Everything runs on this computer. Ghosthands has no account, no telemetry and no cloud service. The action log
          keeps plain-words steps without typed text or clipboard contents.
        </p>
      </div>
    </div>
  );
}

export function SettingsDialog({
  page,
  onPageChange,
  onClose,
  agents,
  devices,
  result,
  health,
  onRefreshHealth,
  layout,
  onLayoutAction,
}: {
  page: SettingsPageId;
  onPageChange: (page: SettingsPageId) => void;
  onClose: () => void;
  agents: AgentsView;
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  health: readonly DeviceHealth[];
  onRefreshHealth: () => void;
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
}) {
  const close = (): void => {
    onClose();
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('button[aria-controls="settings-menu"]')?.focus();
    });
  };

  const onNavKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % SETTINGS_PAGES.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + SETTINGS_PAGES.length) % SETTINGS_PAGES.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SETTINGS_PAGES.length - 1;
    else return;
    const target = SETTINGS_PAGES[next];
    if (target === undefined) return;
    event.preventDefault();
    onPageChange(target.id);
    document.getElementById(`settings-tab-${target.id}`)?.focus();
  };

  const pageLabel = SETTINGS_PAGES.find((entry) => entry.id === page)?.label ?? "Settings";

  return (
    <TrapDialog titleId="settings-dialog-title" onClose={close}>
      <header className="settings-head">
        <div>
          <span className="label">Settings</span>
          <h2 id="settings-dialog-title" className="heading">
            {pageLabel}
          </h2>
        </div>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={close}>
          <Icon name="x" />
        </button>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          <div role="tablist" aria-orientation="vertical" aria-label="Settings sections">
            {SETTINGS_PAGES.map((entry, index) => (
              <button
                key={entry.id}
                id={`settings-tab-${entry.id}`}
                type="button"
                role="tab"
                aria-selected={entry.id === page}
                aria-controls={`settings-page-${entry.id}`}
                tabIndex={entry.id === page ? 0 : -1}
                onClick={() => onPageChange(entry.id)}
                onKeyDown={(event) => onNavKeyDown(event, index)}
              >
                <Icon name={entry.icon} size="sm" />
                {entry.label}
              </button>
            ))}
          </div>
        </nav>
        <section
          id={`settings-page-${page}`}
          className="settings-page"
          role="tabpanel"
          aria-labelledby={`settings-tab-${page}`}
          tabIndex={-1}
        >
          {page === "agents" && <AgentsSettings agents={agents} />}
          {page === "configure" && <ConfigureSettings />}
          {page === "scripts" && <ScriptApiSettings port={agents.state?.port} />}
          {page === "devices" && (
            <DevicesSettings devices={devices} result={result} health={health} onRefreshHealth={onRefreshHealth} />
          )}
          {page === "appearance" && <AppearanceSettings layout={layout} onLayoutAction={onLayoutAction} />}
          {page === "about" && <AboutSettings />}
        </section>
      </div>
    </TrapDialog>
  );
}
