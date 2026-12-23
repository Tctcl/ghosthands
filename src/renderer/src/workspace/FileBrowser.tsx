import { useCallback, useEffect, useState, type DragEvent } from "react";
import type { DeviceFileEntry, LocalFileEntry } from "../../../shared/files.js";
import { ANDROID_ROOT, deviceParent } from "../../../shared/files.js";
import { formatBytes } from "./model";

const DRAG_TYPE = "application/x-ghosthands-file";

type Side = "device" | "local";

interface DragItem {
  readonly side: Side;
  readonly path: string;
  readonly name: string;
  readonly kind: "file" | "directory";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The parent of an absolute PC path. At a drive or filesystem root it returns the path unchanged. */
function localParentPath(path: string): string {
  const sep = path.includes("\\") ? "\\" : "/";
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = trimmed.lastIndexOf(sep);
  if (cut < 0) return path;
  if (sep === "\\" && cut <= 2) return `${trimmed.slice(0, 2)}\\`;
  const parent = trimmed.slice(0, cut);
  return parent === "" ? "/" : parent;
}

/**
 * The Files browser for a phone: the device under /sdcard on the left, this PC on the right,
 * starting at your home folder. Drag a row onto the other pane, or use the copy buttons, to copy
 * between them. Ghosthands never deletes anything on the phone.
 */
export function FileBrowser({
  serial,
  name,
  reachable,
}: {
  readonly serial: string;
  readonly name: string;
  readonly reachable: boolean;
}) {
  const [devPath, setDevPath] = useState(ANDROID_ROOT);
  const [devEntries, setDevEntries] = useState<readonly DeviceFileEntry[]>();
  const [devError, setDevError] = useState<string>();
  const [devLoading, setDevLoading] = useState(false);

  const [localPath, setLocalPath] = useState<string>();
  const [localEntries, setLocalEntries] = useState<readonly LocalFileEntry[]>();
  const [localError, setLocalError] = useState<string>();
  const [localLoading, setLocalLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [dropSide, setDropSide] = useState<Side>();

  const loadDevice = useCallback(
    async (path: string): Promise<void> => {
      if (!reachable) return;
      setDevLoading(true);
      try {
        const result = await window.ghosthands.filesListAndroid(serial, path);
        if (result.ok) {
          setDevEntries(result.entries);
          setDevError(undefined);
        } else {
          setDevEntries(undefined);
          setDevError(result.error);
        }
      } catch (cause) {
        setDevEntries(undefined);
        setDevError(errorText(cause));
      } finally {
        setDevLoading(false);
      }
    },
    [reachable, serial],
  );

  const loadLocal = useCallback(async (path?: string): Promise<void> => {
    setLocalLoading(true);
    try {
      const result = await window.ghosthands.filesListLocal(path);
      if (result.ok) {
        setLocalPath(result.path);
        setLocalEntries(result.entries);
        setLocalError(undefined);
      } else {
        setLocalError(result.error);
      }
    } catch (cause) {
      setLocalError(errorText(cause));
    } finally {
      setLocalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!reachable) return;
    let cancelled = false;
    window.ghosthands.filesListAndroid(serial, ANDROID_ROOT).then(
      (result) => {
        if (cancelled) return;
        if (result.ok) {
          setDevEntries(result.entries);
          setDevError(undefined);
        } else {
          setDevEntries(undefined);
          setDevError(result.error);
        }
      },
      (cause: unknown) => {
        if (cancelled) return;
        setDevEntries(undefined);
        setDevError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reachable, serial]);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.filesListLocal().then(
      (result) => {
        if (cancelled) return;
        if (result.ok) {
          setLocalPath(result.path);
          setLocalEntries(result.entries);
          setLocalError(undefined);
        } else {
          setLocalError(result.error);
        }
      },
      (cause: unknown) => {
        if (cancelled) return;
        setLocalError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const goDevice = (path: string): void => {
    setDevPath(path);
    setMessage(undefined);
    void loadDevice(path);
  };
  const goLocal = (path: string): void => {
    setMessage(undefined);
    void loadLocal(path);
  };

  const copyToPc = async (remotePath: string): Promise<void> => {
    if (localPath === undefined || busy) return;
    const dest = localPath;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await window.ghosthands.filesPullAndroid(serial, remotePath, dest);
      setMessage(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error });
      if (result.ok) await loadLocal(dest);
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const copyToDevice = async (localItemPath: string): Promise<void> => {
    if (busy) return;
    const dest = devPath;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await window.ghosthands.filesPushAndroid(serial, localItemPath, dest);
      setMessage(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error });
      if (result.ok) await loadDevice(dest);
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const onDragStart = (item: DragItem) => (event: DragEvent<HTMLElement>): void => {
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
    event.dataTransfer.setData("text/plain", item.name);
    event.dataTransfer.effectAllowed = "copy";
  };

  const allowDrop = (target: Side) => (event: DragEvent<HTMLElement>): void => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (dropSide !== target) setDropSide(target);
  };

  const onDrop = (target: Side) => (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDropSide(undefined);
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    if (raw === "") return;
    let item: DragItem;
    try {
      item = JSON.parse(raw) as DragItem;
    } catch {
      return;
    }
    if (item.side === target) return;
    if (target === "local") void copyToPc(item.path);
    else void copyToDevice(item.path);
  };

  const localParent = localPath === undefined ? undefined : localParentPath(localPath);
  const showLocalUp = localParent !== undefined && localParent !== localPath;
  const showDeviceUp = devPath !== ANDROID_ROOT;

  return (
    <div className="file-browser">
      {message !== undefined && (
        <p className={message.ok ? "dw-success fb-message" : "dw-error fb-message"} role="status">
          {message.text}
        </p>
      )}

      <div className="fb-panes">
        <section
          className={dropSide === "device" ? "fb-pane is-drop" : "fb-pane"}
          aria-label={`Files on ${name}`}
          onDragOver={allowDrop("device")}
          onDragLeave={() => setDropSide(undefined)}
          onDrop={onDrop("device")}
        >
          <header className="fb-pane-head">
            <span className="fb-pane-title">{name}</span>
            <code className="fb-path-text" title={devPath}>
              {devPath}
            </code>
            <button type="button" className="btn xs" disabled={devLoading || !reachable} onClick={() => goDevice(devPath)}>
              {devLoading ? "Reading" : "Refresh"}
            </button>
          </header>
          <div className="fb-list" role="list">
            {!reachable ? (
              <p className="dw-note">Connect the phone and allow USB debugging to browse its files.</p>
            ) : devError !== undefined ? (
              <p className="dw-error" role="alert">
                {devError}
              </p>
            ) : (
              <>
                {showDeviceUp && (
                  <button type="button" className="fb-row fb-up" onClick={() => goDevice(deviceParent(devPath))}>
                    <span className="fb-name fb-dir">..</span>
                  </button>
                )}
                {devEntries !== undefined && devEntries.length === 0 && !showDeviceUp && (
                  <p className="dw-note">This folder is empty.</p>
                )}
                {devEntries?.map((entry) => (
                  <div
                    key={entry.path}
                    role="listitem"
                    className="fb-row"
                    draggable
                    onDragStart={onDragStart({ side: "device", path: entry.path, name: entry.name, kind: entry.kind })}
                  >
                    {entry.kind === "directory" ? (
                      <button type="button" className="fb-name fb-dir" onClick={() => goDevice(entry.path)}>
                        {entry.name}
                      </button>
                    ) : (
                      <span className="fb-name">{entry.name}</span>
                    )}
                    <span className="fb-size">{entry.size === undefined ? "" : formatBytes(entry.size)}</span>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={busy}
                      title="Copy to this PC"
                      onClick={() => void copyToPc(entry.path)}
                    >
                      Copy to PC
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>

        <section
          className={dropSide === "local" ? "fb-pane is-drop" : "fb-pane"}
          aria-label="Files on this PC"
          onDragOver={allowDrop("local")}
          onDragLeave={() => setDropSide(undefined)}
          onDrop={onDrop("local")}
        >
          <header className="fb-pane-head">
            <span className="fb-pane-title">This PC</span>
            <code className="fb-path-text" title={localPath ?? ""}>
              {localPath ?? "Loading"}
            </code>
            <button
              type="button"
              className="btn xs"
              disabled={localLoading || localPath === undefined}
              onClick={() => localPath !== undefined && goLocal(localPath)}
            >
              {localLoading ? "Reading" : "Refresh"}
            </button>
          </header>
          <div className="fb-list" role="list">
            {localError !== undefined ? (
              <p className="dw-error" role="alert">
                {localError}
              </p>
            ) : (
              <>
                {showLocalUp && localParent !== undefined && (
                  <button type="button" className="fb-row fb-up" onClick={() => goLocal(localParent)}>
                    <span className="fb-name fb-dir">..</span>
                  </button>
                )}
                {localEntries !== undefined && localEntries.length === 0 && !showLocalUp && (
                  <p className="dw-note">This folder is empty.</p>
                )}
                {localEntries?.map((entry) => (
                  <div
                    key={entry.path}
                    role="listitem"
                    className="fb-row"
                    draggable
                    onDragStart={onDragStart({ side: "local", path: entry.path, name: entry.name, kind: entry.kind })}
                  >
                    {entry.kind === "directory" ? (
                      <button type="button" className="fb-name fb-dir" onClick={() => goLocal(entry.path)}>
                        {entry.name}
                      </button>
                    ) : (
                      <span className="fb-name">{entry.name}</span>
                    )}
                    <span className="fb-size">{entry.size === undefined ? "" : formatBytes(entry.size)}</span>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={busy || !reachable}
                      title={reachable ? `Copy to ${name}` : "Connect the phone first."}
                      onClick={() => void copyToDevice(entry.path)}
                    >
                      Copy to phone
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      </div>
      {busy && (
        <p className="dw-note fb-message" role="status">
          Copying. Large folders can take a while.
        </p>
      )}
    </div>
  );
}
