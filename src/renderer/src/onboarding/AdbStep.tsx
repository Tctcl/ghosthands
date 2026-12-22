import { useCallback, useEffect, useState } from "react";
import type { ConnectAdbInfo } from "../../../shared/connect.js";
import { AdbTermsDialog, useAdbInstaller } from "../AdbSetup";
import { Icon } from "../Icons";
import { detectAdb } from "./setupDetection";
import { WarningIcon } from "./SetupIcons";

const PLATFORM_TOOLS_PAGE_URL = "https://developer.android.com/tools/releases/platform-tools";

function adbErrorInfo(error: unknown): ConnectAdbInfo {
  return {
    adbPath: "",
    platform: "unknown",
    error: error instanceof Error ? error.message : String(error),
  };
}

export function AdbStep() {
  const [adbInfo, setAdbInfo] = useState<ConnectAdbInfo>();
  const [checking, setChecking] = useState(true);
  const [pickHint, setPickHint] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setChecking(true);
    try {
      setAdbInfo(await window.ghosthands.connectAdbInfo());
    } catch (error) {
      setAdbInfo(adbErrorInfo(error));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.connectAdbInfo().then(
      (info) => {
        if (cancelled) return;
        setAdbInfo(info);
        setChecking(false);
      },
      (error: unknown) => {
        if (cancelled) return;
        setAdbInfo(adbErrorInfo(error));
        setChecking(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const installer = useAdbInstaller(() => {
    void load();
  });
  const detection = checking && adbInfo === undefined ? { status: "checking" as const } : detectAdb(adbInfo);

  if (detection.status === "found") {
    return (
      <div className="setup-card setup-adb-card">
        <div className="setup-card-head">
          <span className="setup-card-icon ok">
            <Icon name="check" size="sm" />
          </span>
          <h2 className="setup-card-title">adb found</h2>
          <span className="setup-chip ok">Ready</span>
        </div>
        <dl className="setup-facts">
          <dt>Version</dt>
          <dd>{detection.version ?? "Not reported"}</dd>
          <dt>Path</dt>
          <dd className="code">{detection.displayPath}</dd>
        </dl>
        <p className="setup-card-text">Everything is ready. You can change this later in Settings.</p>
      </div>
    );
  }

  if (detection.status === "checking") {
    return (
      <div className="setup-card setup-adb-card">
        <div className="setup-card-head">
          <span className="setup-card-icon ok">
            <Icon name="refresh" size="sm" />
          </span>
          <h2 className="setup-card-title">Checking for adb</h2>
        </div>
        <p className="setup-card-text">Looking for adb on this computer.</p>
      </div>
    );
  }

  const unsupported = installer.info?.supported === false;

  return (
    <>
      <div className="setup-card setup-adb-card">
        <div className="setup-card-head">
          <span className="setup-card-icon warn">
            <WarningIcon size={16} />
          </span>
          <h2 className="setup-card-title">adb not found</h2>
          <span className="setup-chip warn">Action needed</span>
        </div>
        <p className="setup-card-text">
          Ghosthands needs Android platform tools to connect a phone. It can install them for you, or you can pick the
          folder where they already are.
        </p>
        <div className="setup-actions-row">
          <button
            type="button"
            className="btn primary"
            onClick={installer.start}
            disabled={installer.downloading || unsupported}
          >
            {installer.downloading ? "Downloading platform tools" : "Install platform tools for me"}
          </button>
          <button type="button" className="btn" onClick={() => setPickHint(true)}>
            I'll pick the folder
          </button>
        </div>
        {unsupported && (
          <p className="setup-note">
            Automatic install works on Windows 10 and Windows 11 only. Install Android platform tools yourself, then
            click Check again.
          </p>
        )}
        {installer.failure !== undefined && <p className="small error-text setup-inline-error">{installer.failure}</p>}
        {installer.done && <p className="setup-ok">Platform-tools downloaded. Checking for adb again.</p>}
        {pickHint ? (
          <p className="setup-note">
            Install Android platform tools yourself, then click Check again.{" "}
            <a className="doc-link" href={PLATFORM_TOOLS_PAGE_URL} target="_blank" rel="noreferrer">
              Open the platform-tools page
            </a>
            .{" "}
            <button type="button" className="link-button" onClick={() => void load()} disabled={checking}>
              {checking ? "Checking" : "Check again"}
            </button>
          </p>
        ) : (
          <p className="setup-note">No folder is picked yet.</p>
        )}
      </div>
      {installer.asking && <AdbTermsDialog onCancel={installer.cancel} onAccept={installer.accept} />}
    </>
  );
}
