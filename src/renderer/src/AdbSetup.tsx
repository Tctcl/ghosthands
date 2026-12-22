import { useEffect, useState } from "react";
import type { AdbSetupInfo } from "../../shared/api.js";

const PLATFORM_TOOLS_PAGE_URL = "https://developer.android.com/tools/releases/platform-tools";
const PLATFORM_TOOLS_DOWNLOAD_URL = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip";

/**
 * Shown beside the sidebar's "adb isn't working" notice. Offers the one-click download
 * of Google's platform-tools after showing Google's terms once.
 */
export function AdbSetup({
  error,
  onDownloaded,
  onInstalled,
}: {
  error?: string | undefined;
  onDownloaded?: () => void;
  onInstalled?: () => void;
}) {
  const [info, setInfo] = useState<AdbSetupInfo>();
  const [asking, setAsking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.adbSetupInfo().then((next) => {
      if (!cancelled) setInfo(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const download = async (acceptTerms: boolean): Promise<void> => {
    setAsking(false);
    setDownloading(true);
    setFailure(undefined);
    try {
      const result = await window.ghosthands.downloadAdb(acceptTerms);
      if (result.ok) {
        setDone(true);
        setInfo((current) =>
          current === undefined ? current : { ...current, installed: true, termsAccepted: true },
        );
        onDownloaded?.();
        onInstalled?.();
      } else {
        setFailure(result.error);
      }
    } catch {
      setFailure("The download could not start. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  const start = (): void => {
    if (info?.termsAccepted === true) {
      void download(false);
    } else {
      setAsking(true);
    }
  };

  return (
    <>
      {error !== undefined ? (
        <p className="notice small">
          <strong>adb isn't working.</strong> {error}
        </p>
      ) : (
        <p className="small muted">
          adb is found from <code className="code">ADB_PATH</code>, <code className="code">ANDROID_HOME</code> or{" "}
          <code className="code">PATH</code>. Ghosthands never bundles adb.
        </p>
      )}
      {info !== undefined && !info.installed && !done && (
        <p className="small muted">
          {info.supported
            ? "If adb is missing, Ghosthands can download Google's platform-tools after you accept Google's terms."
            : "Automatic download works on Windows 10 and Windows 11 only. Install Android platform tools yourself, or set ADB_PATH."}
        </p>
      )}
      {info !== undefined && info.supported && !done && (
        <div className="confirm-row">
          {downloading ? (
            <p className="small muted">Downloading Android SDK Platform-Tools from Google...</p>
          ) : (
            <div className="confirm-actions">
              <button type="button" className="button compact" onClick={start} disabled={downloading}>
                Download adb
              </button>
            </div>
          )}
          {failure !== undefined && <p className="small error-text">{failure}</p>}
        </div>
      )}
      {done && <p className="small muted">Platform-tools downloaded. Checking for devices again.</p>}
      {asking && (
        <div className="dialog-backdrop" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="adb-setup-title">
            <h2 id="adb-setup-title" className="heading">
              Download adb
            </h2>
            <p className="body">
              Ghosthands downloads Google's Android SDK Platform-Tools for Windows. The files are adb.exe and the
              libraries it needs.
            </p>
            <p className="body">It downloads the archive from Google at:</p>
            <code className="snippet code">{PLATFORM_TOOLS_DOWNLOAD_URL}</code>
            <p className="body">
              Android SDK Platform-Tools is Google's software, not Ghosthands'. It is distributed under Google's terms.
              Read them on the{" "}
              <a className="link-button" href={PLATFORM_TOOLS_PAGE_URL} target="_blank" rel="noreferrer">
                Android SDK Platform-Tools page
              </a>
              .
            </p>
            <p className="small muted">
              Ghosthands unpacks the files into its app data folder. It does not bundle adb.
            </p>
            <div className="dialog-actions">
              <button type="button" className="button" onClick={() => setAsking(false)} autoFocus>
                Cancel
              </button>
              <button type="button" className="button primary" onClick={() => void download(true)}>
                Accept and download
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
