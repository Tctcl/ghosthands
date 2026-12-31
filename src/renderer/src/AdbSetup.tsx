import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { AdbSetupInfo } from "../../shared/api.js";
import { sanitizeMessagePaths } from "./onboarding/setupDetection";

const PLATFORM_TOOLS_PAGE_URL = "https://developer.android.com/tools/releases/platform-tools";
const PLATFORM_TOOLS_DOWNLOAD_URL = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip";

/** The computer's system name for users, not the Node platform code. */
export function platformLabel(platform: string | undefined): string {
  switch (platform) {
    case "win32":
      return "Windows";
    case "darwin":
      return "macOS";
    case "linux":
      return "Linux";
    default:
      return "Unknown";
  }
}

/** True when adb is missing or broken, so the download help is worth showing. */
export function adbSetupMissing(
  info: { readonly adbPath: string; readonly error?: string } | undefined,
  error: string | undefined,
): boolean {
  if (error !== undefined) return true;
  if (info === undefined) return false;
  return info.error !== undefined || info.adbPath.trim() === "";
}

export interface AdbInstaller {
  readonly info: AdbSetupInfo | undefined;
  readonly asking: boolean;
  readonly downloading: boolean;
  readonly failure: string | undefined;
  readonly done: boolean;
  readonly start: () => void;
  readonly accept: () => void;
  readonly cancel: () => void;
}

/**
 * The existing adb download flow: checks whether Ghosthands can install Google's platform-tools
 * and whether Google's terms were accepted, then shows the terms dialog once.
 */
export function useAdbInstaller(onInstalled?: () => void): AdbInstaller {
  const [info, setInfo] = useState<AdbSetupInfo>();
  const [asking, setAsking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState(false);
  const onInstalledRef = useRef(onInstalled);

  useEffect(() => {
    onInstalledRef.current = onInstalled;
  }, [onInstalled]);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.adbSetupInfo().then(
      (next) => {
        if (!cancelled) setInfo(next);
      },
      () => {
        if (!cancelled) setInfo({ supported: false, termsAccepted: false, installed: false, platform: "unknown" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const download = useCallback(async (acceptTerms: boolean): Promise<void> => {
    setDownloading(true);
    setFailure(undefined);
    try {
      const result = await window.ghosthands.downloadAdb(acceptTerms);
      if (result.ok) {
        setDone(true);
        setInfo((current) =>
          current === undefined ? current : { ...current, installed: true, termsAccepted: true },
        );
        onInstalledRef.current?.();
      } else {
        setFailure(sanitizeMessagePaths(result.error));
      }
    } catch {
      setFailure("The download could not start. Try again.");
    } finally {
      setDownloading(false);
    }
  }, []);

  const start = useCallback((): void => {
    if (info?.termsAccepted === true) {
      void download(false);
    } else {
      setAsking(true);
    }
  }, [info, download]);

  const accept = useCallback((): void => {
    setAsking(false);
    void download(true);
  }, [download]);

  const cancel = useCallback((): void => {
    setAsking(false);
  }, []);

  return { info, asking, downloading, failure, done, start, accept, cancel };
}

export function AdbTermsDialog({
  onCancel,
  onAccept,
}: {
  readonly onCancel: () => void;
  readonly onAccept: () => void;
}) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adb-setup-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="adb-setup-title" className="heading">
          Download adb
        </h2>
        <p className="body">
          Ghosthands downloads Google's Android SDK Platform-Tools for Windows. The files are adb.exe and the libraries it
          needs.
        </p>
        <p className="body">It downloads the archive from Google at:</p>
        <code className="snippet code">{PLATFORM_TOOLS_DOWNLOAD_URL}</code>
        <p className="body">
          Android SDK Platform-Tools is Google's software, not Ghosthands'. It is distributed under Google's terms. Read
          them on the{" "}
          <a className="link-button" href={PLATFORM_TOOLS_PAGE_URL} target="_blank" rel="noreferrer">
            Android SDK Platform-Tools page
          </a>
          .
        </p>
        <p className="small muted">
          Ghosthands unpacks the files into its app data folder. It does not bundle adb.
        </p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="button primary" onClick={onAccept}>
            Accept and download
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shown in Settings and beside the sidebar's "adb isn't working" notice. Offers the one-click
 * download of Google's platform-tools after showing Google's terms once.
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
  const installer = useAdbInstaller(() => {
    onDownloaded?.();
    onInstalled?.();
  });

  const errorText = error === undefined ? undefined : sanitizeMessagePaths(error);

  return (
    <>
      {errorText !== undefined ? (
        <p className="notice small">
          <strong>adb isn't working.</strong> {errorText}
        </p>
      ) : (
        <p className="small muted">
          Ghosthands looks for adb on this computer. If it is missing, it can download Google's platform-tools after you
          accept Google's terms. Ghosthands never bundles adb.
        </p>
      )}
      {installer.info !== undefined && !installer.info.installed && !installer.done && (
        <p className="small muted">
          {installer.info.supported
            ? "If adb is missing, Ghosthands can download Google's platform-tools after you accept Google's terms."
            : "Automatic download works on Windows 10 and Windows 11 only. Install Android platform tools yourself."}
        </p>
      )}
      {installer.info !== undefined && installer.info.supported && !installer.done && (
        <div className="confirm-row">
          {installer.downloading ? (
            <p className="small muted">Downloading Android SDK Platform-Tools from Google...</p>
          ) : (
            <div className="confirm-actions">
              <button type="button" className="button compact" onClick={installer.start} disabled={installer.downloading}>
                Download adb
              </button>
            </div>
          )}
          {installer.failure !== undefined && <p className="small error-text">{installer.failure}</p>}
        </div>
      )}
      {installer.done && <p className="small muted">Platform-tools downloaded. Checking for devices again.</p>}
      {installer.asking && <AdbTermsDialog onCancel={installer.cancel} onAccept={installer.accept} />}
    </>
  );
}
