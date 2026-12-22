import { useState } from "react";
import { AndroidFileCopy } from "./AndroidFileCopy";

function folderLabel(folder: string | undefined): string {
  return folder === undefined ? "No folder chosen yet." : folder;
}

export function BackupsSection({
  serial,
  name,
  isSwitch,
  reachable,
  androidDestination,
  androidDestinationError,
  onChooseAndroidDestination,
  switchFolder,
  onSwitchFolderChosen,
}: {
  readonly serial: string;
  readonly name: string;
  readonly isSwitch: boolean;
  readonly reachable: boolean;
  readonly androidDestination: string | undefined;
  readonly androidDestinationError: string | undefined;
  readonly onChooseAndroidDestination: () => Promise<void>;
  readonly switchFolder: string | undefined;
  readonly onSwitchFolderChosen: (path: string) => void;
}) {
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [savesRemote, setSavesRemote] = useState("/saves");
  const [savesLocal, setSavesLocal] = useState("saves-backup");
  const [albumLocal, setAlbumLocal] = useState("Album");

  const chooseFolder = async (): Promise<void> => {
    const outcome = await window.ghosthands.switchChooseFolder();
    if (outcome.ok) {
      onSwitchFolderChosen(outcome.path);
      setMessage({ ok: true, text: `PC folder set to ${outcome.path}.` });
    } else if (outcome.cancelled !== true) {
      setMessage({ ok: false, text: outcome.error });
    }
  };

  const backupSaves = async (): Promise<void> => {
    if (!isSwitch) return;
    setBusy("backup");
    setMessage(undefined);
    try {
      const remote = savesRemote.trim() === "" ? "/saves" : savesRemote.trim();
      const local = savesLocal.trim() === "" ? "saves-backup" : savesLocal.trim();
      const outcome = await window.ghosthands.switchBackupSaves(serial, remote, local);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const restoreSaves = async (): Promise<void> => {
    if (!isSwitch) return;
    setBusy("restore");
    setMessage(undefined);
    try {
      const local = savesLocal.trim() === "" ? "saves-backup" : savesLocal.trim();
      const remote = savesRemote.trim() === "" ? "/saves" : savesRemote.trim();
      const outcome = await window.ghosthands.switchRestoreSaves(serial, local, remote);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const pullAlbum = async (): Promise<void> => {
    if (!isSwitch) return;
    setBusy("album");
    setMessage(undefined);
    try {
      const local = albumLocal.trim();
      const outcome =
        local === ""
          ? await window.ghosthands.switchPullAlbum(serial)
          : await window.ghosthands.switchPullAlbum(serial, local);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(undefined);
    }
  };

  if (!isSwitch) {
    return (
      <div className="dw-page">
        <header className="dw-page-head">
          <div className="dw-page-copy">
            <h1 className="dw-page-title">Backups</h1>
            <p className="dw-page-sub">
              Back up photos and other folders from {name} to a folder on this PC. Nothing is deleted on the phone.
            </p>
          </div>
        </header>
        <section className="dw-card" aria-label="Back up phone files">
          <h2 className="dw-card-title">Back up folders</h2>
          <AndroidFileCopy
            serial={serial}
            reachable={reachable}
            destination={androidDestination}
            destinationError={androidDestinationError}
            onChooseDestination={onChooseAndroidDestination}
            preselectPhotos
            actionLabel="Back up selected"
            intro="Photo, camera and video folders are selected for you. Add or clear folders, choose a PC folder, then copy."
          />
        </section>
      </div>
    );
  }

  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Backups</h1>
          <p className="dw-page-sub">
            Save folders from {name} to a folder on this PC, or restore a save backup you kept.
          </p>
        </div>
      </header>

      <div className="dw-folder-row">
        <span className="dw-label">PC folder</span>
        <code className="code">{folderLabel(switchFolder)}</code>
        <button type="button" className="btn sm" disabled={busy !== undefined} onClick={() => void chooseFolder()}>
          {switchFolder === undefined ? "Choose PC folder" : "Change PC folder"}
        </button>
      </div>
      {message !== undefined && (
        <p className={message.ok ? "dw-success" : "dw-error"} role="status">
          {message.text}
        </p>
      )}

      <div className="dw-grid-2">
        <section className="dw-card" aria-labelledby="dw-saves-title">
          <div>
            <span className="dw-label">Saves</span>
            <h2 id="dw-saves-title" className="dw-card-title">
              Back up or restore saves
            </h2>
          </div>
          <p className="dw-note">Back up a save before a risky step, or restore a copy you kept. Copies stay inside the chosen PC folder.</p>
          <div className="dw-field-row">
            <label className="dw-field">
              Switch saves path
              <input
                className="input"
                type="text"
                value={savesRemote}
                disabled={busy !== undefined}
                onChange={(event) => setSavesRemote(event.target.value)}
              />
            </label>
            <label className="dw-field">
              PC relative folder
              <input
                className="input"
                type="text"
                value={savesLocal}
                disabled={busy !== undefined}
                onChange={(event) => setSavesLocal(event.target.value)}
              />
            </label>
          </div>
          <div className="dw-actions">
            <button
              type="button"
              className="btn sm primary"
              disabled={switchFolder === undefined || busy !== undefined}
              onClick={() => void backupSaves()}
            >
              {busy === "backup" ? "Backing up" : "Back up saves"}
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={switchFolder === undefined || busy !== undefined}
              onClick={() => void restoreSaves()}
            >
              {busy === "restore" ? "Restoring" : "Restore saves"}
            </button>
          </div>
        </section>

        <section className="dw-card" aria-labelledby="dw-album-title">
          <div>
            <span className="dw-label">Album</span>
            <h2 id="dw-album-title" className="dw-card-title">
              Copy screenshots and videos
            </h2>
          </div>
          <p className="dw-note">Copies /Nintendo/Album from the Switch to the chosen PC folder.</p>
          <label className="dw-field">
            PC relative folder
            <input
              className="input"
              type="text"
              value={albumLocal}
              disabled={busy !== undefined}
              onChange={(event) => setAlbumLocal(event.target.value)}
            />
          </label>
          <div className="dw-actions">
            <button
              type="button"
              className="btn sm primary"
              disabled={switchFolder === undefined || busy !== undefined}
              onClick={() => void pullAlbum()}
            >
              {busy === "album" ? "Copying" : "Pull album"}
            </button>
            <span className="dw-note">Screenshots and videos only; saves stay untouched.</span>
          </div>
        </section>
      </div>
    </div>
  );
}
