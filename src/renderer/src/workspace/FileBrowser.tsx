import { useEffect, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { DeviceFileEntry, FilePreviewResult, LocalFileEntry } from "../../../shared/files.js";
import { ANDROID_ROOT, deviceParent, fileTypeLabel } from "../../../shared/files.js";
import { nextSelection, nextSort, sortEntries, type FileSort, type SortKey } from "./fileSelection";
import { formatBytes } from "./model";

const DRAG_TYPE = "application/x-ghosthands-file";

type Side = "device" | "local";

/** A file or folder in either pane. Folders have no size. */
interface Entry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
}

interface DragItem {
  readonly side: Side;
  readonly path: string;
  readonly name: string;
  readonly kind: "file" | "directory";
}

/** Which file, if any, a pane wants previewed: exactly one file is selected. */
export type PreviewTarget = Entry | undefined;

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

/** One pane of the browser: a path header, a selectable list, and a "copy selected" footer. */
function FilePane({
  side,
  title,
  path,
  entries,
  error,
  loading,
  parentPath,
  placeholder,
  isDropTarget,
  sendLabel,
  sendDisabled,
  onNavigate,
  onRefresh,
  onSend,
  onPreview,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  readonly side: Side;
  readonly title: string;
  readonly path: string | undefined;
  readonly entries: readonly Entry[] | undefined;
  readonly error: string | undefined;
  readonly loading: boolean;
  /** The parent path for the `..` row, or undefined at the root. */
  readonly parentPath: string | undefined;
  /** Shown in place of the list when the pane cannot be read (e.g. the phone is offline). */
  readonly placeholder: string | undefined;
  readonly isDropTarget: boolean;
  readonly sendLabel: string;
  readonly sendDisabled: boolean;
  readonly onNavigate: (path: string) => void;
  readonly onRefresh: () => void;
  readonly onSend: (paths: readonly string[]) => Promise<void>;
  readonly onPreview: (target: PreviewTarget) => void;
  readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
  readonly onDragLeave: () => void;
  readonly onDrop: (event: DragEvent<HTMLElement>) => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string>();
  const [sort, setSort] = useState<FileSort>({ key: "name", dir: "asc" });

  const sorted = entries === undefined ? undefined : sortEntries(entries, sort);
  const order = sorted?.map((entry) => entry.path) ?? [];

  const reportPreview = (paths: ReadonlySet<string>): void => {
    if (paths.size !== 1) {
      onPreview(undefined);
      return;
    }
    const [only] = paths;
    const entry = entries?.find((candidate) => candidate.path === only);
    onPreview(entry !== undefined && entry.kind === "file" ? entry : undefined);
  };

  const clearSelection = (): void => {
    setSelected(new Set());
    setAnchor(undefined);
    onPreview(undefined);
  };

  const navigate = (target: string): void => {
    clearSelection();
    onNavigate(target);
  };

  const selectRow = (entry: Entry, mods: { readonly ctrl: boolean; readonly shift: boolean }): void => {
    const next = nextSelection(order, selected, anchor, entry.path, mods);
    setSelected(next.paths);
    setAnchor(next.anchor);
    reportPreview(next.paths);
  };

  const onRowClick = (entry: Entry) => (event: MouseEvent<HTMLButtonElement>): void => {
    selectRow(entry, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey });
  };

  const onRowKeyDown = (entry: Entry) => (event: KeyboardEvent<HTMLButtonElement>): void => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      const all = new Set(order);
      setSelected(all);
      setAnchor(order[0]);
      reportPreview(all);
      return;
    }
    if (event.key === "Enter" && entry.kind === "directory") {
      event.preventDefault();
      navigate(entry.path);
    }
  };

  const onRowDoubleClick = (entry: Entry) => (): void => {
    if (entry.kind === "directory") navigate(entry.path);
  };

  const onDragStart = (entry: Entry) => (event: DragEvent<HTMLElement>): void => {
    const chosen = selected.has(entry.path) && selected.size > 0 ? [...selected] : [entry.path];
    const items: DragItem[] = chosen
      .map((p) => entries?.find((candidate) => candidate.path === p))
      .filter((found): found is Entry => found !== undefined)
      .map((found) => ({ side, path: found.path, name: found.name, kind: found.kind }));
    if (items.length === 0) items.push({ side, path: entry.path, name: entry.name, kind: entry.kind });
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(items));
    event.dataTransfer.setData("text/plain", items.map((item) => item.name).join(", "));
    event.dataTransfer.effectAllowed = "copy";
  };

  const sendSelected = async (): Promise<void> => {
    if (selected.size === 0) return;
    const paths = [...selected];
    await onSend(paths);
    clearSelection();
  };

  const showUp = parentPath !== undefined && parentPath !== path;

  const columnHeader = (key: SortKey, label: string) => (
    <button
      type="button"
      className={sort.key === key ? "fb-col is-active" : "fb-col"}
      aria-pressed={sort.key === key}
      onClick={() => setSort((current) => nextSort(current, key))}
    >
      {label}
      <span className="fb-sort" aria-hidden="true">
        {sort.key === key ? (sort.dir === "asc" ? "▲" : "▼") : ""}
      </span>
    </button>
  );

  return (
    <section
      className={isDropTarget ? "fb-pane is-drop" : "fb-pane"}
      aria-label={`Files on ${title}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="fb-pane-head">
        <span className="fb-pane-title">{title}</span>
        <code className="fb-path-text" title={path ?? ""}>
          {path ?? "Loading"}
        </code>
        <button type="button" className="btn xs" disabled={loading || path === undefined} onClick={onRefresh}>
          {loading ? "Reading" : "Refresh"}
        </button>
      </header>
      <div className="fb-list" role="list">
        {placeholder !== undefined ? (
          <p className="dw-note">{placeholder}</p>
        ) : error !== undefined ? (
          <p className="dw-error" role="alert">
            {error}
          </p>
        ) : (
          <>
            <div className="fb-cols">
              {columnHeader("name", "Name")}
              {columnHeader("type", "Type")}
              {columnHeader("size", "Size")}
            </div>
            {showUp && parentPath !== undefined && (
              <button type="button" className="fb-row fb-up" onClick={() => navigate(parentPath)}>
                <span className="fb-name fb-dir">..</span>
              </button>
            )}
            {entries !== undefined && entries.length === 0 && !showUp && <p className="dw-note">This folder is empty.</p>}
            {sorted?.map((entry) => (
              <button
                key={entry.path}
                type="button"
                role="listitem"
                aria-pressed={selected.has(entry.path)}
                className={selected.has(entry.path) ? "fb-row is-selected" : "fb-row"}
                draggable
                onClick={onRowClick(entry)}
                onDoubleClick={onRowDoubleClick(entry)}
                onKeyDown={onRowKeyDown(entry)}
                onDragStart={onDragStart(entry)}
              >
                <span className={entry.kind === "directory" ? "fb-name fb-dir" : "fb-name"}>{entry.name}</span>
                <span className="fb-type">{fileTypeLabel(entry)}</span>
                <span className="fb-size">{entry.size === undefined ? "" : formatBytes(entry.size)}</span>
              </button>
            ))}
          </>
        )}
      </div>
      <footer className="fb-pane-foot">
        <span className="fb-count">{selected.size > 0 ? `${selected.size} selected` : ""}</span>
        <button
          type="button"
          className="btn xs primary"
          disabled={selected.size === 0 || sendDisabled}
          onClick={() => void sendSelected()}
        >
          {sendLabel}
        </button>
      </footer>
    </section>
  );
}

/** Renders the fetched preview of one file. */
function PreviewBody({ result, name }: { readonly result: FilePreviewResult | undefined; readonly name: string }) {
  if (result === undefined) return <p className="dw-note">Loading preview.</p>;
  switch (result.kind) {
    case "image":
      return <img className="fb-preview-img" src={result.dataUrl} alt={name} />;
    case "text":
      return (
        <pre className="fb-preview-text">
          {result.text}
          {result.truncated ? "\n…" : ""}
        </pre>
      );
    case "too-big":
      return <p className="dw-note">This file is too big to preview.</p>;
    case "error":
      return (
        <p className="dw-error" role="alert">
          {result.error}
        </p>
      );
    case "none":
      return <p className="dw-note">No preview for this file.</p>;
  }
}

/**
 * The Files browser for a phone: the device under /sdcard on the left, this PC on the right, starting
 * at your home folder. Select rows (Ctrl or Shift for more than one, Ctrl+A for all) and copy them
 * with the button, or drag them onto the other pane. Select a single image or text file to preview
 * it beside them. Ghosthands never deletes anything on the phone.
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

  const [preview, setPreview] = useState<{ readonly side: Side; readonly entry: Entry }>();
  const [previewResult, setPreviewResult] = useState<FilePreviewResult>();

  const loadDevice = async (path: string): Promise<void> => {
    if (!reachable) return;
    setDevLoading(true);
    try {
      const result = await window.ghosthands.filesListAndroid(serial, path);
      if (result.ok) {
        setDevPath(result.path);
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
  };

  const loadLocal = async (path?: string): Promise<void> => {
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
  };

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

  // Fetch a preview whenever the selected single file changes.
  useEffect(() => {
    if (preview === undefined) return;
    let cancelled = false;
    const { side, entry } = preview;
    const request =
      side === "device"
        ? window.ghosthands.filesPreviewAndroid(serial, entry.path)
        : window.ghosthands.filesPreviewLocal(entry.path);
    request.then(
      (result) => {
        if (!cancelled) setPreviewResult(result);
      },
      (cause: unknown) => {
        if (!cancelled) setPreviewResult({ kind: "error", error: errorText(cause) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [preview, serial]);

  const goDevice = (path: string): void => {
    setMessage(undefined);
    void loadDevice(path);
  };
  const goLocal = (path: string): void => {
    setMessage(undefined);
    void loadLocal(path);
  };

  const onPreview = (side: Side) => (target: PreviewTarget): void => {
    if (target === undefined) {
      setPreview((current) => (current?.side === side ? undefined : current));
      setPreviewResult(undefined);
      return;
    }
    setPreview({ side, entry: target });
    setPreviewResult(undefined);
  };

  const copyToPc = async (remotePaths: readonly string[]): Promise<void> => {
    if (localPath === undefined || busy || remotePaths.length === 0) return;
    const dest = localPath;
    setBusy(true);
    setMessage(undefined);
    let done = 0;
    const failed: string[] = [];
    try {
      for (const remotePath of remotePaths) {
        const result = await window.ghosthands.filesPullAndroid(serial, remotePath, dest);
        if (result.ok) done += 1;
        else failed.push(result.error);
      }
      await loadLocal(dest);
      setMessage(copySummary(done, failed, "this PC"));
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const copyToDevice = async (localPaths: readonly string[]): Promise<void> => {
    if (busy || localPaths.length === 0) return;
    const dest = devPath;
    setBusy(true);
    setMessage(undefined);
    let done = 0;
    const failed: string[] = [];
    try {
      for (const localItemPath of localPaths) {
        const result = await window.ghosthands.filesPushAndroid(serial, localItemPath, dest);
        if (result.ok) done += 1;
        else failed.push(result.error);
      }
      await loadDevice(dest);
      setMessage(copySummary(done, failed, name));
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(false);
    }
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
    let items: readonly DragItem[];
    try {
      const parsed: unknown = JSON.parse(raw);
      items = Array.isArray(parsed) ? (parsed as DragItem[]) : [parsed as DragItem];
    } catch {
      return;
    }
    const fromOther = items.filter((item) => item.side !== target).map((item) => item.path);
    if (fromOther.length === 0) return;
    if (target === "local") void copyToPc(fromOther);
    else void copyToDevice(fromOther);
  };

  const localParent = localPath === undefined ? undefined : localParentPath(localPath);

  return (
    <div className="file-browser">
      {message !== undefined && (
        <p className={message.ok ? "dw-success fb-message" : "dw-error fb-message"} role="status">
          {message.text}
        </p>
      )}

      <div className={preview !== undefined ? "fb-body is-previewing" : "fb-body"}>
        <div className="fb-panes">
          <FilePane
            side="device"
            title={name}
            path={devPath}
            entries={devEntries}
            error={devError}
            loading={devLoading}
            parentPath={devPath === ANDROID_ROOT ? undefined : deviceParent(devPath)}
            placeholder={reachable ? undefined : "Connect the phone and allow USB debugging to browse its files."}
            isDropTarget={dropSide === "device"}
            sendLabel="Copy to PC"
            sendDisabled={busy || localPath === undefined}
            onNavigate={goDevice}
            onRefresh={() => goDevice(devPath)}
            onSend={copyToPc}
            onPreview={onPreview("device")}
            onDragOver={allowDrop("device")}
            onDragLeave={() => setDropSide(undefined)}
            onDrop={onDrop("device")}
          />

          <FilePane
            side="local"
            title="This PC"
            path={localPath}
            entries={localEntries}
            error={localError}
            loading={localLoading}
            parentPath={localParent}
            placeholder={undefined}
            isDropTarget={dropSide === "local"}
            sendLabel="Copy to phone"
            sendDisabled={busy || !reachable}
            onNavigate={goLocal}
            onRefresh={() => localPath !== undefined && goLocal(localPath)}
            onSend={copyToDevice}
            onPreview={onPreview("local")}
            onDragOver={allowDrop("local")}
            onDragLeave={() => setDropSide(undefined)}
            onDrop={onDrop("local")}
          />
        </div>

        {preview !== undefined && (
          <section className="fb-preview" aria-label={`Preview of ${preview.entry.name}`}>
            <header className="fb-preview-head">
              <span className="fb-preview-name">{preview.entry.name}</span>
              <button type="button" className="btn xs" onClick={() => onPreview(preview.side)(undefined)}>
                Close
              </button>
            </header>
            <div className="fb-preview-body">
              <PreviewBody result={previewResult} name={preview.entry.name} />
            </div>
          </section>
        )}
      </div>

      {busy && (
        <p className="dw-note fb-message" role="status">
          Copying. Large folders can take a while.
        </p>
      )}
    </div>
  );
}

/** A one-line result after copying several items. */
function copySummary(
  done: number,
  failed: readonly string[],
  dest: string,
): { readonly ok: boolean; readonly text: string } {
  if (failed.length === 0) {
    return { ok: true, text: `Copied ${done} ${done === 1 ? "item" : "items"} to ${dest}.` };
  }
  const items = done === 1 ? "item" : "items";
  return { ok: false, text: `Copied ${done} ${items} to ${dest}; ${failed.length} failed: ${failed.join("; ")}` };
}
