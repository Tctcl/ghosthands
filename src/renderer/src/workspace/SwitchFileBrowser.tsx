import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SwitchFileEntry } from "../../../shared/switch.js";
import { formatBytes, joinRemotePath, parentRemotePath } from "./model";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function baseName(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/").filter((part) => part !== "");
  return parts.at(-1) ?? "";
}

export function SwitchFileBrowser({
  ip,
  folder,
  onFolderChosen,
}: {
  readonly ip: string;
  readonly folder: string | undefined;
  readonly onFolderChosen: (path: string) => void;
}) {
  const [path, setPath] = useState("/");
  const [pathInput, setPathInput] = useState("/");
  const [entries, setEntries] = useState<readonly SwitchFileEntry[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [uploadLocal, setUploadLocal] = useState("");
  const [uploadRemote, setUploadRemote] = useState("");

  const load = useCallback(
    async (target: string): Promise<void> => {
      try {
        const outcome = await window.ghosthands.switchListFiles(ip, target);
        if (outcome.ok) {
          setEntries(outcome.entries);
          setError(undefined);
        } else {
          setEntries(undefined);
          setError(outcome.error);
        }
      } catch (cause) {
        setEntries(undefined);
        setError(errorText(cause));
      } finally {
        setLoading(false);
      }
    },
    [ip],
  );

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.switchListFiles(ip, path).then(
      (outcome) => {
        if (cancelled) return;
        if (outcome.ok) {
          setEntries(outcome.entries);
          setError(undefined);
        } else {
          setEntries(undefined);
          setError(outcome.error);
        }
        setLoading(false);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setEntries(undefined);
        setError(errorText(cause));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ip, path]);

  const refresh = (): void => {
    setLoading(true);
    setError(undefined);
    void load(path);
  };

  const go = (next: string): void => {
    setPath(next);
    setPathInput(next);
    setLoading(true);
    setError(undefined);
    setMessage(undefined);
  };

  const submitPath = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const next = pathInput.trim() === "" ? "/" : pathInput.trim();
    go(next.startsWith("/") ? next : `/${next}`);
  };

  const chooseFolder = async (): Promise<void> => {
    setError(undefined);
    const outcome = await window.ghosthands.switchChooseFolder();
    if (outcome.ok) {
      onFolderChosen(outcome.path);
      setMessage({ ok: true, text: `PC folder set to ${outcome.path}.` });
    } else if (outcome.cancelled !== true) {
      setMessage({ ok: false, text: outcome.error });
    }
  };

  const copyFromSwitch = async (entry: SwitchFileEntry): Promise<void> => {
    if (folder === undefined) return;
    setBusy(entry.path);
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchCopyFromSwitch(ip, entry.path, entry.name);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  const copyToSwitch = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (folder === undefined) return;
    const local = uploadLocal.trim();
    if (local === "") return;
    const remote = uploadRemote.trim() === "" ? joinRemotePath(path, baseName(local)) : uploadRemote.trim();
    setBusy("upload");
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchCopyToSwitch(ip, local, remote);
      if (outcome.ok) {
        setMessage({ ok: true, text: outcome.message });
        setUploadLocal("");
        setUploadRemote("");
        setLoading(true);
        void load(path);
      } else {
        setMessage({ ok: false, text: outcome.error });
      }
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  const sorted = [...(entries ?? [])].toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="dw-form">
      <div className="dw-folder-row">
        <span className="dw-label">PC folder</span>
        {folder === undefined ? (
          <span className="dw-note">No folder chosen yet. Ghosthands only writes inside the folder you pick.</span>
        ) : (
          <code className="code">{folder}</code>
        )}
        <button type="button" className="btn sm" disabled={busy !== undefined} onClick={() => void chooseFolder()}>
          {folder === undefined ? "Choose PC folder" : "Change folder"}
        </button>
      </div>

      <div className="dw-ftp-path">
        <button
          type="button"
          className="btn sm"
          disabled={path === "/" || loading}
          onClick={() => go(parentRemotePath(path))}
        >
          Up
        </button>
        <form className="dw-inline-field" onSubmit={submitPath}>
          <input
            className="input"
            type="text"
            value={pathInput}
            aria-label="Switch folder path"
            placeholder="/"
            onChange={(event) => setPathInput(event.target.value)}
          />
          <button type="submit" className="btn sm">
            Open
          </button>
        </form>
        <button type="button" className="btn sm" disabled={loading} onClick={refresh}>
          {loading ? "Reading" : "Refresh"}
        </button>
      </div>

      {error !== undefined && (
        <p className="dw-error" role="alert">
          {error}
        </p>
      )}
      {message !== undefined && (
        <p className={message.ok ? "dw-success" : "dw-error"} role="status">
          {message.text}
        </p>
      )}

      {loading && entries === undefined ? (
        <p className="dw-note">Reading {path} over FTP.</p>
      ) : entries !== undefined && sorted.length === 0 ? (
        <p className="dw-note">This folder is empty.</p>
      ) : (
        sorted.length > 0 && (
          <ul className="dw-file-list" aria-label={`Files in ${path}`}>
            {sorted.map((entry) => (
              <li key={entry.path} className="dw-file-row">
                {entry.kind === "directory" ? (
                  <>
                    <button type="button" className="dw-dir-button" onClick={() => go(entry.path)}>
                      {entry.name}/
                    </button>
                    <span className="dw-file-meta">Folder</span>
                    <span />
                  </>
                ) : (
                  <>
                    <span className="dw-file-name">{entry.name}</span>
                    <span className="dw-file-meta">{entry.size === undefined ? "" : formatBytes(entry.size)}</span>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={folder === undefined || busy !== undefined}
                      title={folder === undefined ? "Choose a PC folder first." : `Copy ${entry.name} to the chosen folder`}
                      onClick={() => void copyFromSwitch(entry)}
                    >
                      {busy === entry.path ? "Copying" : "Copy to PC"}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )
      )}

      <form className="dw-form" onSubmit={(event) => void copyToSwitch(event)}>
        <span className="dw-label">Upload from the chosen PC folder</span>
        <div className="dw-field-row">
          <label className="dw-field">
            Local file
            <input
              className="input"
              type="text"
              value={uploadLocal}
              placeholder="homebrew/example.nro"
              disabled={folder === undefined || busy !== undefined}
              onChange={(event) => setUploadLocal(event.target.value)}
            />
          </label>
          <label className="dw-field">
            Switch path
            <input
              className="input"
              type="text"
              value={uploadRemote}
              placeholder={joinRemotePath(path, "example.nro")}
              disabled={folder === undefined || busy !== undefined}
              onChange={(event) => setUploadRemote(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="btn sm"
            disabled={folder === undefined || busy !== undefined || uploadLocal.trim() === ""}
          >
            {busy === "upload" ? "Uploading" : "Upload"}
          </button>
        </div>
        <p className="dw-note">Paths are relative to the PC folder you chose.</p>
      </form>
    </div>
  );
}
