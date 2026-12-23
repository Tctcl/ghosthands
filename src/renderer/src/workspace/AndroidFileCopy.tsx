import { useCallback, useEffect, useState } from "react";
import type { PullFolderResult, SdcardFolderInfo } from "../../../shared/rescue.js";
import { photoFolderNames } from "./model";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function AndroidFileCopy({
  serial,
  reachable,
  destination,
  destinationError,
  onChooseDestination,
  preselectPhotos = false,
  actionLabel = "Copy files off",
  intro,
}: {
  readonly serial: string;
  readonly reachable: boolean;
  readonly destination: string | undefined;
  readonly destinationError: string | undefined;
  readonly onChooseDestination: () => Promise<void>;
  readonly preselectPhotos?: boolean;
  readonly actionLabel?: string;
  readonly intro?: string;
}) {
  const [folders, setFolders] = useState<readonly SdcardFolderInfo[]>();
  const [loading, setLoading] = useState(true);
  const [folderError, setFolderError] = useState<string>();
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [pulling, setPulling] = useState(false);
  const [progress, setProgress] = useState<{ readonly index: number; readonly total: number; readonly folder: string }>();
  const [results, setResults] = useState<readonly PullFolderResult[]>([]);

  const selectDefault = useCallback(
    (list: readonly SdcardFolderInfo[]): readonly string[] => {
      if (preselectPhotos) return photoFolderNames(list);
      return list
        .filter((folder) => !folder.path.includes("/Android/media/"))
        .map((folder) => folder.name);
    },
    [preselectPhotos],
  );

  const load = useCallback(async (): Promise<void> => {
    if (!reachable) return;
    try {
      const outcome = await window.ghosthands.rescueListFolders(serial);
      if (outcome.ok) {
        setFolders(outcome.folders);
        setChecked(selectDefault(outcome.folders));
        setFolderError(undefined);
      } else {
        setFolders(undefined);
        setFolderError(outcome.error);
      }
    } catch (error) {
      setFolders(undefined);
      setFolderError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [reachable, serial, selectDefault]);

  useEffect(() => {
    if (!reachable) return;
    let cancelled = false;
    window.ghosthands.rescueListFolders(serial).then(
      (outcome) => {
        if (cancelled) return;
        if (outcome.ok) {
          setFolders(outcome.folders);
          setChecked(selectDefault(outcome.folders));
          setFolderError(undefined);
        } else {
          setFolders(undefined);
          setFolderError(outcome.error);
        }
        setLoading(false);
      },
      (error: unknown) => {
        if (cancelled) return;
        setFolders(undefined);
        setFolderError(errorText(error));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reachable, selectDefault, serial]);

  const refresh = (): void => {
    setLoading(true);
    setFolderError(undefined);
    void load();
  };

  const toggle = (name: string): void => {
    setChecked((list) =>
      list.includes(name) ? list.filter((item) => item !== name) : [...list, name],
    );
  };

  const copy = async (): Promise<void> => {
    if (!reachable || destination === undefined || checked.length === 0 || pulling) return;
    setPulling(true);
    setResults([]);
    try {
      const total = checked.length;
      for (const [index, folder] of checked.entries()) {
        setProgress({ index: index + 1, total, folder });
        const outcome = await window.ghosthands.rescuePullFolder(serial, folder);
        setResults((previous) => [...previous, outcome]);
      }
    } finally {
      setProgress(undefined);
      setPulling(false);
    }
  };

  const succeeded = results.filter((item) => item.ok).length;
  const failed = results.length - succeeded;

  return (
    <div className="dw-form">
      {intro !== undefined && <p className="dw-note">{intro}</p>}
      {!reachable ? (
        <div className="dw-empty">
          <strong>Phone not reachable</strong>
          <span>Connect the phone, unlock it and allow USB debugging, then check again.</span>
        </div>
      ) : (
        <>
          <div className="dw-folder-row">
            <span className="dw-label">PC folder</span>
            {destination === undefined ? (
              <span className="dw-note">No folder chosen yet. Copies go only to a folder you pick.</span>
            ) : (
              <code className="code">{destination}</code>
            )}
            <button type="button" className="btn sm" disabled={pulling} onClick={() => void onChooseDestination()}>
              {destination === undefined ? "Choose PC folder" : "Change folder"}
            </button>
          </div>
          {destinationError !== undefined && (
            <p className="dw-error" role="alert">
              {destinationError}
            </p>
          )}

          {loading && <p className="dw-note">Reading folders under /sdcard.</p>}
          {folderError !== undefined && (
            <p className="dw-error" role="alert">
              {folderError}
            </p>
          )}
          {!loading && folderError === undefined && folders !== undefined && folders.length === 0 && (
            <p className="dw-note">No folders were found under /sdcard. The phone may still be locked.</p>
          )}
          {folders !== undefined && folders.length > 0 && (
            <ul className="dw-folder-list" aria-label="Folders under /sdcard">
              {folders.map((folder) => (
                <li key={folder.path}>
                  <label className="dw-folder-item">
                    <input
                      type="checkbox"
                      checked={checked.includes(folder.name)}
                      disabled={pulling}
                      onChange={() => toggle(folder.name)}
                    />
                    <span className="dw-folder-name">{folder.label}</span>
                    <span className="dw-folder-path">{folder.path}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}

          <div className="dw-actions">
            <button
              type="button"
              className="btn sm"
              disabled={loading || pulling}
              onClick={refresh}
            >
              {loading ? "Reading folders" : "Refresh folders"}
            </button>
            <button
              type="button"
              className="btn sm primary"
              disabled={pulling || destination === undefined || checked.length === 0}
              title={
                destination === undefined
                  ? "Choose a PC folder first."
                  : checked.length === 0
                    ? "Select at least one folder."
                    : undefined
              }
              data-usage="file-copy"
              onClick={() => void copy()}
            >
              {pulling ? "Copying" : actionLabel}
            </button>
            {checked.length > 0 && !pulling && (
              <span className="dw-note">
                {checked.length} folder{checked.length === 1 ? "" : "s"} selected
              </span>
            )}
          </div>

          {progress !== undefined && (
            <p className="dw-note" role="status">
              Copying {progress.index} of {progress.total}: /sdcard/{progress.folder}
            </p>
          )}

          {results.length > 0 && (
            <div className="dw-form" role="status">
              <p className="dw-note">
                Copied {succeeded} of {results.length} folder{results.length === 1 ? "" : "s"}.
                {failed > 0 ? ` ${failed} failed.` : ""}
              </p>
              <ul className="dw-result-list">
                {results.map((item, index) => (
                  <li
                    key={`${index}-${item.folder}`}
                    className={item.ok ? "dw-result-item" : "dw-result-item fail"}
                  >
                    {item.ok ? item.message : `/sdcard/${item.folder}: ${item.error}`}
                    {item.ok && item.filesSkipped > 0 ? ` ${item.filesSkipped} skipped.` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
