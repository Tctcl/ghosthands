import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserKind } from "../../shared/extension-protocol.js";
import type { ExtensionFolder, OwnBrowsersCode, OwnBrowsersState } from "../../shared/browsers.js";
import { Icon } from "./Icons";

const BROWSER_NAMES: Readonly<Record<BrowserKind, string>> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };
const DEFAULT_PORT = 47110;
const CONNECT_BROWSERS: readonly BrowserKind[] = ["chrome", "edge", "firefox"];

/** The steps for one browser, separately for Chrome, Edge and Firefox. */
export interface ConnectBrowserGuide {
  readonly label: string;
  readonly steps: readonly string[];
  readonly note?: string;
  readonly folder: ExtensionFolder;
  readonly folderLabel: string;
}

const CONNECT_BROWSER_GUIDES: Readonly<Record<BrowserKind, ConnectBrowserGuide>> = {
  chrome: {
    label: "Chrome",
    steps: [
      "Open chrome://extensions and turn on Developer mode.",
      'Choose "Load unpacked" and pick the folder.',
      "Click the Ghosthands icon and type the code.",
    ],
    folder: "chrome",
    folderLabel: "Open the extension's folder",
  },
  edge: {
    label: "Edge",
    steps: [
      "Open edge://extensions and turn on Developer mode.",
      'Choose "Load unpacked" and pick the folder.',
      "Click the Ghosthands icon and type the code.",
    ],
    folder: "chrome",
    folderLabel: "Open the extension's folder",
  },
  firefox: {
    label: "Firefox",
    steps: [
      "Open about:debugging#/runtime/this-firefox.",
      'Choose "Load Temporary Add-on" and pick manifest.json in the folder.',
    ],
    note: "Firefox forgets it when it closes, until the extension is signed.",
    folder: "firefox",
    folderLabel: "Open the extension's folder",
  },
};

export function connectBrowserGuide(kind: BrowserKind): ConnectBrowserGuide {
  return CONNECT_BROWSER_GUIDES[kind];
}

/** The browser the dialog starts on: one being connected now, else a paired one, else Chrome. */
export function initialConnectBrowser(
  browsers: OwnBrowsersState["browsers"],
): BrowserKind {
  const connected = browsers.find((browser) => browser.connected);
  if (connected !== undefined) return connected.browser;
  const paired = browsers[0];
  return paired?.browser ?? "chrome";
}

export function connectBrowserState(
  kind: BrowserKind,
  browsers: OwnBrowsersState["browsers"],
): string {
  const mine = browsers.filter((browser) => browser.browser === kind);
  if (mine.length === 0) return "Not paired";
  const tabs = mine.reduce((total, browser) => total + browser.tabs, 0);
  const anyConnected = mine.some((browser) => browser.connected);
  if (!anyConnected) return "Not connected";
  return `Connected, ${tabs} ${tabs === 1 ? "tab" : "tabs"} handed over`;
}

/** The name the user knows a browser by. */
export function ownBrowserName(kind: BrowserKind): string {
  return BROWSER_NAMES[kind];
}

/** The time a code is still valid, such as "2:00 left". */
export function formatCodeTimeLeft(until: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`;
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface OwnBrowsersViewProps {
  readonly enabled: boolean;
  readonly port: number;
  readonly browsers: OwnBrowsersState["browsers"];
  readonly code: OwnBrowsersCode | undefined;
  readonly expired: boolean;
  readonly now: number;
  readonly confirming: string | undefined;
  readonly busy: string | undefined;
  readonly error: string | undefined;
  readonly onCode: () => void;
  readonly onCancelCode: () => void;
  readonly onConfirm: (id: string | undefined) => void;
  readonly onForget: (id: string) => void;
  readonly onOpenFolder: (folder: ExtensionFolder) => void;
  /** The Connect tab folds each browser's install steps except the one being connected. */
  readonly connect?: boolean;
}

function ConnectBrowserSteps({
  browsers,
  onOpenFolder,
}: {
  readonly browsers: OwnBrowsersState["browsers"];
  readonly onOpenFolder: (folder: ExtensionFolder) => void;
}) {
  const [open, setOpen] = useState<BrowserKind | undefined>(() => initialConnectBrowser(browsers));
  return (
    <div className="connect-browser-folds">
      <p className="small muted">Choose the browser you are connecting to see its steps.</p>
      {CONNECT_BROWSERS.map((kind) => {
        const guide = connectBrowserGuide(kind);
        const expanded = open === kind;
        const panelId = `connect-browser-${kind}-steps`;
        return (
          <div key={kind} className="connect-browser-fold">
            <button
              type="button"
              className="connect-browser-toggle"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setOpen(expanded ? undefined : kind)}
            >
              <span className="connect-browser-name">{guide.label}</span>
              <span className="connect-browser-state">{connectBrowserState(kind, browsers)}</span>
              <Icon name="chevron" size="xs" className={expanded ? "connect-fold-chevron is-open" : "connect-fold-chevron"} />
            </button>
            {expanded && (
              <div id={panelId} className="connect-browser-guide">
                <ol className="settings-list small">
                  {guide.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {guide.note !== undefined && <p className="small muted">{guide.note}</p>}
                <div className="settings-inline-actions">
                  <button type="button" className="btn xs" onClick={() => onOpenFolder(guide.folder)}>
                    {guide.folderLabel}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function OwnBrowsersView({
  enabled,
  port,
  browsers,
  code,
  expired,
  now,
  confirming,
  busy,
  error,
  onCode,
  onCancelCode,
  onConfirm,
  onForget,
  onOpenFolder,
  connect = false,
}: OwnBrowsersViewProps) {
  if (!enabled) return null;
  const activeCode = code !== undefined && now < code.until ? code : undefined;
  const codeEnded = activeCode === undefined && (expired || code !== undefined);
  const connected = browsers.filter((browser) => browser.connected).length;
  return (
    <div className="settings-card">
      <section className="panel-section">
        <div className="connect-choice-head">
          <h3 className="connect-choice-title">Your own browsers</h3>
          <span className="connect-choice-state">
            <span className={connected > 0 ? "dot ready" : "dot"} aria-hidden="true" />
            {connected > 0
              ? `${connected} connected`
              : browsers.length > 0
                ? "Not connected"
                : "None paired"}
          </span>
        </div>
        <p className="small muted">
          Agents can use tabs in your own browser that you hand over, with your sign-ins. They never see other tabs.
        </p>
        {port !== DEFAULT_PORT && (
          <p className="small muted">{`Ghosthands uses port ${port}. Set the same port in the extension before you pair.`}</p>
        )}
        {error !== undefined && (
          <p className="small error-text" role="alert">
            {error}
          </p>
        )}
        {browsers.length > 0 && (
          <ul className="permission-list">
            {browsers.map((browser) => {
              const name = ownBrowserName(browser.browser);
              return (
                <li key={browser.id} className="permission-row">
                  {confirming === browser.id ? (
                    <div className="confirm-row">
                      <p className="small muted">
                        {`Remove ${name}? Its extension can't connect until you pair it again.`}
                      </p>
                      <div className="confirm-actions">
                        <button
                          type="button"
                          className="btn xs"
                          disabled={busy === browser.id}
                          onClick={() => onConfirm(undefined)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn xs danger"
                          disabled={busy === browser.id}
                          onClick={() => onForget(browser.id)}
                        >
                          {busy === browser.id ? "Removing" : "Remove"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="permission-text">
                        <span className="agent-name">{name}</span>
                        <span className="small muted">
                          {browser.connected
                            ? `Connected, ${browser.tabs} ${browser.tabs === 1 ? "tab" : "tabs"} handed over`
                            : "Not connected"}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={busy === browser.id}
                        title={busy === browser.id ? "Removing the browser." : undefined}
                        onClick={() => onConfirm(browser.id)}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {browsers.length > 0 && (
          <p className="small">Open a page, click the Ghosthands icon, then choose "Hand this tab to agents".</p>
        )}
        {connect ? (
          <ConnectBrowserSteps browsers={browsers} onOpenFolder={onOpenFolder} />
        ) : (
          <div className="own-browser-steps">
            <div className="own-browser-step">
              <p className="small">
                <strong>Chrome or Edge</strong>
              </p>
              <ol className="settings-list small">
                <li>Open chrome://extensions (edge://extensions) and turn on Developer mode.</li>
                <li>Choose "Load unpacked" and pick the folder.</li>
                <li>Click the Ghosthands icon and type the code.</li>
              </ol>
              <div className="settings-inline-actions">
                <button type="button" className="btn xs" onClick={() => onOpenFolder("chrome")}>
                  Open the extension's folder
                </button>
              </div>
            </div>
            <div className="own-browser-step">
              <p className="small">
                <strong>Firefox</strong>
              </p>
              <ol className="settings-list small">
                <li>Open about:debugging#/runtime/this-firefox.</li>
                <li>Choose "Load Temporary Add-on" and pick manifest.json in the folder.</li>
              </ol>
              <p className="small muted">Firefox forgets it when it closes, until the extension is signed.</p>
              <div className="settings-inline-actions">
                <button type="button" className="btn xs" onClick={() => onOpenFolder("firefox")}>
                  Open the extension's folder
                </button>
              </div>
            </div>
          </div>
        )}
        <p className="small muted">
          While an agent works, Chrome shows a bar that Ghosthands "started debugging this browser". Cancel there takes every tab back.
        </p>
        {activeCode !== undefined ? (
          <div className="own-browser-code">
            <p className="small">Type this code in the extension:</p>
            <p className="own-browser-code-value">{activeCode.code}</p>
            <p className="small muted" role="status">
              {formatCodeTimeLeft(activeCode.until, now)}
            </p>
            <div className="settings-inline-actions">
              <button type="button" className="btn xs" onClick={onCancelCode}>
                Cancel
              </button>
            </div>
          </div>
        ) : codeEnded ? (
          <div className="own-browser-code">
            <p className="small muted">The code has ended. Get a new one to connect a browser.</p>
            <div className="settings-inline-actions">
              <button type="button" className="btn xs" onClick={onCode}>
                Show the code
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-inline-actions">
            <button type="button" className="btn xs" onClick={onCode}>
              Show the code
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export function OwnBrowsersCard({ connect = false }: { readonly connect?: boolean } = {}) {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [port, setPort] = useState(DEFAULT_PORT);
  const [browsers, setBrowsers] = useState<OwnBrowsersState["browsers"]>([]);
  const [code, setCode] = useState<OwnBrowsersCode>();
  const [expired, setExpired] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const mounted = useRef(false);
  const known = useRef<ReadonlySet<string>>(new Set());

  const applyState = useCallback((next: OwnBrowsersState): void => {
    if (!mounted.current) return;
    const added = next.browsers.some((browser) => !known.current.has(browser.id));
    known.current = new Set(next.browsers.map((browser) => browser.id));
    setLoaded(true);
    setEnabled(next.enabled);
    setPort(next.port);
    setBrowsers(next.browsers);
    setError(undefined);
    if (!next.enabled || added) {
      setCode(undefined);
      setExpired(false);
      if (!next.enabled) void window.ghosthands.ownBrowsersEndCode().catch(() => undefined);
    }
  }, []);

  const load = useCallback(
    (): Promise<void> =>
      window.ghosthands.ownBrowsersState().then(applyState, (cause: unknown) => {
        if (mounted.current) {
          setLoaded(true);
          setError(errorText(cause));
        }
      }),
    [applyState],
  );

  useEffect(() => {
    mounted.current = true;
    void load();
    const unsubscribe = window.ghosthands.onOwnBrowsersEvent(applyState);
    return () => {
      mounted.current = false;
      unsubscribe();
      // The code is a secret for two minutes. It does not outlive the card.
      void window.ghosthands.ownBrowsersEndCode().catch(() => undefined);
    };
  }, [applyState, load]);

  useEffect(() => {
    if (code === undefined) return;
    const tick = (): void => {
      const current = Date.now();
      setNow(current);
      if (current >= code.until) {
        setCode(undefined);
        setExpired(true);
        void window.ghosthands.ownBrowsersEndCode().catch(() => undefined);
      }
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [code]);

  const requestCode = async (): Promise<void> => {
    setError(undefined);
    setExpired(false);
    setCode(undefined);
    try {
      const next = await window.ghosthands.ownBrowsersCode();
      if (!mounted.current) {
        if (next !== undefined) void window.ghosthands.ownBrowsersEndCode().catch(() => undefined);
        return;
      }
      if (next === undefined) {
        setError("Your own browsers aren't available.");
        return;
      }
      setNow(Date.now());
      setCode(next);
    } catch (cause) {
      if (mounted.current) setError(errorText(cause));
    }
  };

  const cancelCode = async (): Promise<void> => {
    setCode(undefined);
    setExpired(false);
    try {
      await window.ghosthands.ownBrowsersEndCode();
    } catch (cause) {
      if (mounted.current) setError(errorText(cause));
    }
  };

  const openFolder = async (folder: ExtensionFolder): Promise<void> => {
    setError(undefined);
    try {
      const result = await window.ghosthands.ownBrowsersOpenFolder(folder);
      if (mounted.current && !result.ok) setError(result.error);
    } catch (cause) {
      if (mounted.current) setError(errorText(cause));
    }
  };

  const forget = async (id: string): Promise<void> => {
    setBusy(id);
    setError(undefined);
    try {
      const result = await window.ghosthands.ownBrowsersForget(id);
      if (!mounted.current) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirming(undefined);
      await load();
    } catch (cause) {
      if (mounted.current) setError(errorText(cause));
    } finally {
      if (mounted.current) setBusy(undefined);
    }
  };

  if (!loaded && !enabled && error === undefined) {
    return (
      <div className="settings-card">
        <div className="connect-choice-head">
          <h3 className="connect-choice-title">Your own browsers</h3>
          <span className="connect-choice-state">
            <span className="dot" aria-hidden="true" />
            Checking
          </span>
        </div>
        <p className="small muted" role="status">
          Checking your own browsers.
        </p>
      </div>
    );
  }
  return (
    <OwnBrowsersView
      enabled={enabled}
      port={port}
      browsers={browsers}
      code={code}
      expired={expired}
      now={now}
      confirming={confirming}
      busy={busy}
      error={error}
      onCode={() => void requestCode()}
      onCancelCode={() => void cancelCode()}
      onConfirm={setConfirming}
      onForget={(id) => void forget(id)}
      onOpenFolder={(folder) => void openFolder(folder)}
      connect={connect}
    />
  );
}
