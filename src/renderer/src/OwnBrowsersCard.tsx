import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserKind } from "../../shared/extension-protocol.js";
import type { OwnBrowsersCode, OwnBrowsersState } from "../../shared/browsers.js";

const BROWSER_NAMES: Readonly<Record<BrowserKind, string>> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };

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
}

export function OwnBrowsersView({
  enabled,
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
}: OwnBrowsersViewProps) {
  if (!enabled) return null;
  const activeCode = code !== undefined && now < code.until ? code : undefined;
  const codeEnded = activeCode === undefined && (expired || code !== undefined);
  return (
    <div className="settings-card">
      <section className="panel-section">
        <div className="section-label">
          <span>Your own browsers</span>
          {browsers.length > 0 && <span className="label-extra">{browsers.length}</span>}
        </div>
        <p className="small muted">
          Agents can use tabs in your own browser that you hand over, with your sign-ins. They never see other tabs.
        </p>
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
        {activeCode !== undefined ? (
          <div className="own-browser-code">
            <ol className="settings-list small">
              <li>Install the Ghosthands extension in your browser.</li>
              <li>Open the extension.</li>
              <li>Type this code:</li>
            </ol>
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
                New code
              </button>
              <button type="button" className="btn xs" onClick={onCancelCode}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-inline-actions">
            <button type="button" className="btn xs" onClick={onCode}>
              Connect a browser
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export function OwnBrowsersCard() {
  const [enabled, setEnabled] = useState(false);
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
    setEnabled(next.enabled);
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
        if (mounted.current) setError(errorText(cause));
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

  return (
    <OwnBrowsersView
      enabled={enabled}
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
    />
  );
}
