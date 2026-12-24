import { useState } from "react";
import type { Device } from "../../../shared/devices.js";
import type { SwitchCapabilities } from "../../../shared/switch.js";
import { Icon } from "../Icons";
import { ScreenView } from "../ScreenView";
import { AndroidFileCopy } from "./AndroidFileCopy";
import { SwitchFileBrowser } from "./SwitchFileBrowser";

type InlinePanel = "backup" | "pull";

export function RescueSection({
  serial,
  name,
  isSwitch,
  reachable,
  hasScreen,
  device,
  capabilities,
  savedPins,
  androidDestination,
  androidDestinationError,
  onChooseAndroidDestination,
  switchFolder,
  onSwitchFolderChosen,
  onDeviceRefresh,
  onOpenRescue,
}: {
  readonly serial: string;
  readonly name: string;
  readonly isSwitch: boolean;
  readonly reachable: boolean;
  readonly hasScreen: boolean;
  readonly device: Device | undefined;
  readonly capabilities: SwitchCapabilities | undefined;
  readonly savedPins: readonly string[];
  readonly androidDestination: string | undefined;
  readonly androidDestinationError: string | undefined;
  readonly onChooseAndroidDestination: () => Promise<void>;
  readonly switchFolder: string | undefined;
  readonly onSwitchFolderChosen: (path: string) => void;
  readonly onDeviceRefresh: () => void;
  readonly onOpenRescue: () => void;
}) {
  const [unlocking, setUnlocking] = useState(false);
  const [unlockMessage, setUnlockMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [openPanel, setOpenPanel] = useState<InlinePanel>();
  const [switchBackupBusy, setSwitchBackupBusy] = useState(false);
  const [switchBackupMessage, setSwitchBackupMessage] = useState<{ readonly ok: boolean; readonly text: string }>();

  const hasPin = savedPins.includes(serial);
  const android = device !== undefined && !isSwitch;
  const dvrReady = (capabilities?.probe.sysDvrModes?.length ?? 0) > 0;
  const ftpdReady = capabilities?.probe.ftpd === true;

  const description = isSwitch
    ? !reachable
      ? `${name} did not answer. Check that it is on and connected to the same network.`
      : !hasScreen
        ? `${name} has no usable screen. These steps work over the network.`
        : `${name} answered and its screen is available. These steps work over the network.`
    : device === undefined
      ? `${name} is not connected. Connect it and allow USB debugging, then check again.`
      : !hasScreen
        ? `${name} has no usable screen. These steps work over adb.`
        : `${name} is reachable and its screen is available. These steps work over adb.`;

  const unlock = async (): Promise<void> => {
    if (!hasPin || isSwitch || unlocking) return;
    setUnlocking(true);
    setUnlockMessage(undefined);
    try {
      const outcome = await window.ghosthands.unlockDevice(serial);
      setUnlockMessage(
        outcome.ok
          ? { ok: outcome.unlocked, text: outcome.message }
          : { ok: false, text: outcome.error },
      );
      if (outcome.ok) onDeviceRefresh();
    } catch (error) {
      setUnlockMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setUnlocking(false);
    }
  };

  const chooseSwitchFolder = async (): Promise<void> => {
    const outcome = await window.ghosthands.switchChooseFolder();
    if (outcome.ok) onSwitchFolderChosen(outcome.path);
    else if (outcome.cancelled !== true) {
      setSwitchBackupMessage({ ok: false, text: outcome.error });
    }
  };

  const backupSwitchAlbum = async (): Promise<void> => {
    if (switchFolder === undefined) return;
    setSwitchBackupBusy(true);
    setSwitchBackupMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchPullAlbum(serial, "Album");
      setSwitchBackupMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (error) {
      setSwitchBackupMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSwitchBackupBusy(false);
    }
  };

  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Rescue</h1>
          <p className="dw-page-sub">{description}</p>
        </div>
        <div className="dw-actions">
          {!isSwitch && (
            <button type="button" className="btn sm" data-usage="rescue-open" onClick={onOpenRescue}>
              Broken screen or touch
            </button>
          )}
          <button type="button" className="btn sm" onClick={onDeviceRefresh}>
            Check again
          </button>
        </div>
      </header>

      <section className="dw-works-card" aria-labelledby="dw-works-title">
        <div className="dw-card-head dw-works-head">
          <h2 id="dw-works-title" className="dw-label">
            What still works
          </h2>
        </div>
        <div className="dw-works-item">
          <span className={`dw-check-icon ${reachable ? "ok" : "fail"}`} aria-hidden="true">
            {reachable ? <Icon name="check" size="sm" /> : <Icon name="x" size="sm" />}
          </span>
          <div className="dw-works-copy">
            <span className="dw-works-title">{isSwitch ? "Network" : "adb"}</span>
            <span className="dw-works-sub">
              {isSwitch
                ? reachable
                  ? "Console modules are answering"
                  : "No answer from the console"
                : device === undefined
                  ? "No phone connected"
                  : reachable
                    ? "Commands still run"
                    : `adb reports ${device.state}`}
            </span>
          </div>
        </div>
        <div className="dw-works-item">
          <span className={`dw-check-icon ${hasScreen ? "ok" : "warn"}`} aria-hidden="true">
            {hasScreen ? <Icon name="check" size="sm" /> : <Icon name="info" size="sm" />}
          </span>
          <div className="dw-works-copy">
            <span className="dw-works-title">Screen</span>
            <span className="dw-works-sub">{hasScreen ? "Screen available" : "No usable screen"}</span>
          </div>
        </div>
      </section>

      <div className="dw-rescue-layout">
        <ol className="dw-rescue-steps" aria-label="Rescue steps">
          <li className="dw-rescue-step">
            <div className="dw-rescue-step-row">
              <span className="dw-step-num" aria-hidden="true">
                1
              </span>
              <div className="dw-step-copy">
                <h2 className="dw-step-title">Unlock with saved PIN</h2>
                <p className="dw-step-desc">
                  {isSwitch
                    ? "The Switch home screen has no lock screen. Nothing to unlock."
                    : "Ghosthands types the saved PIN for you. Agents can never read it."}
                </p>
              </div>
              {isSwitch ? (
                <span className="dw-chip">Not needed</span>
              ) : (
                <span className={`dw-chip ${hasPin ? "ok" : "warn"}`}>{hasPin ? "PIN saved" : "No PIN saved"}</span>
              )}
              {isSwitch ? (
                <span />
              ) : (
                <button
                  type="button"
                  className="btn sm"
                  disabled={!hasPin || !android || !reachable || unlocking}
                  title={
                    hasPin
                      ? "Type the saved PIN on the phone"
                      : "Save a PIN for this phone in Settings, then try again."
                  }
                  onClick={() => void unlock()}
                >
                  {unlocking ? "Unlocking" : "Unlock"}
                </button>
              )}
            </div>
            {!isSwitch && !hasPin && (
              <p className="dw-note">No saved PIN for {name}. Save one in Settings under Devices and adb.</p>
            )}
            {unlockMessage !== undefined && (
              <p className={unlockMessage.ok ? "dw-success" : "dw-error"} role="status">
                {unlockMessage.text}
              </p>
            )}
          </li>

          <li className="dw-rescue-step">
            <div className="dw-rescue-step-row">
              <span className="dw-step-num" aria-hidden="true">
                2
              </span>
              <div className="dw-step-copy">
                <h2 className="dw-step-title">Mirror screen</h2>
                <p className="dw-step-desc">
                  {isSwitch
                    ? "Show the console screen through SysDVR."
                    : "Show the phone screen in a window on this PC."}
                </p>
              </div>
              <span
                className={`dw-chip ${
                  isSwitch ? (dvrReady ? "ok" : "warn") : hasScreen ? "ok" : "fail"
                }`}
              >
                {isSwitch ? (dvrReady ? "Ready" : "No SysDVR") : hasScreen ? "Ready" : "Screen unavailable"}
              </span>
              {isSwitch ? (
                <button type="button" className="btn sm" onClick={onDeviceRefresh}>
                  Check again
                </button>
              ) : (
                <button
                  type="button"
                  className="btn sm"
                  disabled={!hasScreen}
                  title={hasScreen ? "Start a screen session" : "The phone has no usable screen."}
                  onClick={() => setMirrorOpen(true)}
                >
                  Start
                </button>
              )}
            </div>
            {isSwitch && dvrReady && (
              <p className="dw-note">SysDVR is answering in {capabilities?.probe.sysDvrModes?.join(" and ")} mode.</p>
            )}
          </li>

          <li className="dw-rescue-step">
            <div className="dw-rescue-step-row">
              <span className="dw-step-num" aria-hidden="true">
                3
              </span>
              <div className="dw-step-copy">
                <h2 className="dw-step-title">Back up photos</h2>
                <p className="dw-step-desc">
                  {isSwitch
                    ? "Copy screenshots and videos from /Nintendo/Album to a folder you pick."
                    : "Copy photos and videos to a folder you pick."}
                </p>
              </div>
              <span
                className={`dw-chip ${
                  isSwitch ? (ftpdReady ? "ok" : "warn") : reachable ? "ok" : "warn"
                }`}
              >
                {isSwitch ? (ftpdReady ? "Ready" : "No ftpd") : reachable ? "Ready" : "Unavailable"}
              </span>
              <button
                type="button"
                className="btn sm"
                disabled={isSwitch ? !ftpdReady : !reachable}
                onClick={() => setOpenPanel(openPanel === "backup" ? undefined : "backup")}
              >
                Back up
              </button>
            </div>
            {openPanel === "backup" && (
              <div className="dw-step-body">
                {isSwitch ? (
                  <>
                    <div className="dw-folder-row">
                      <span className="dw-label">PC folder</span>
                      {switchFolder === undefined ? (
                        <span className="dw-note">No folder chosen yet.</span>
                      ) : (
                        <code className="code">{switchFolder}</code>
                      )}
                      <button
                        type="button"
                        className="btn sm"
                        disabled={switchBackupBusy}
                        onClick={() => void chooseSwitchFolder()}
                      >
                        {switchFolder === undefined ? "Choose PC folder" : "Change PC folder"}
                      </button>
                    </div>
                    <div className="dw-actions">
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={switchFolder === undefined || switchBackupBusy}
                        onClick={() => void backupSwitchAlbum()}
                      >
                        {switchBackupBusy ? "Copying album" : "Back up album to Album folder"}
                      </button>
                    </div>
                    {switchBackupMessage !== undefined && (
                      <p className={switchBackupMessage.ok ? "dw-success" : "dw-error"} role="status">
                        {switchBackupMessage.text}
                      </p>
                    )}
                  </>
                ) : (
                  <AndroidFileCopy
                    serial={serial}
                    reachable={reachable}
                    destination={androidDestination}
                    destinationError={androidDestinationError}
                    onChooseDestination={onChooseAndroidDestination}
                    preselectPhotos
                    actionLabel="Back up photos"
                    intro="Photo, camera and video folders are selected for you."
                  />
                )}
              </div>
            )}
          </li>

          <li className="dw-rescue-step">
            <div className="dw-rescue-step-row">
              <span className="dw-step-num" aria-hidden="true">
                4
              </span>
              <div className="dw-step-copy">
                <h2 className="dw-step-title">Pull files</h2>
                <p className="dw-step-desc">
                  {isSwitch ? "Copy folders and files from the Switch to this PC." : "Copy folders from the phone to this PC."}
                </p>
              </div>
              <span
                className={`dw-chip ${
                  isSwitch ? (ftpdReady ? "ok" : "warn") : reachable ? "ok" : "warn"
                }`}
              >
                {isSwitch ? (ftpdReady ? "Ready" : "No ftpd") : reachable ? "Ready" : "Unavailable"}
              </span>
              <button
                type="button"
                className="btn sm"
                disabled={isSwitch ? !ftpdReady : !reachable}
                onClick={() => setOpenPanel(openPanel === "pull" ? undefined : "pull")}
              >
                Pull
              </button>
            </div>
            {openPanel === "pull" && (
              <div className="dw-step-body">
                {isSwitch ? (
                  <SwitchFileBrowser
                    ip={serial}
                    folder={switchFolder}
                    onFolderChosen={onSwitchFolderChosen}
                  />
                ) : (
                  <AndroidFileCopy
                    serial={serial}
                    reachable={reachable}
                    destination={androidDestination}
                    destinationError={androidDestinationError}
                    onChooseDestination={onChooseAndroidDestination}
                    actionLabel="Pull files"
                    intro="Choose the folders under /sdcard and a folder on this PC. Ghosthands never deletes anything on the phone."
                  />
                )}
              </div>
            )}
          </li>
        </ol>

        <aside className="dw-risky" aria-labelledby="dw-risky-title">
          <div className="dw-risky-head">
            <h2 id="dw-risky-title" className="dw-risky-title">
              <Icon name="shield" size="sm" />
              Risky actions
            </h2>
            <span className="dw-risky-chip">Asks every time</span>
          </div>
          <p className="dw-note">These can erase data or break the setup. Ghosthands asks before every run.</p>
          <div className="dw-risky-row">
            <div className="dw-risky-copy">
              <span className="dw-risky-name">Wipe phone</span>
              <span className="dw-risky-desc">Erases all data on the phone.</span>
            </div>
            <button
              type="button"
              className="dw-risky-btn"
              disabled
              title="Not built in this version."
            >
              Wipe
            </button>
          </div>
          <div className="dw-risky-row">
            <div className="dw-risky-copy">
              <span className="dw-risky-name">Flash firmware</span>
              <span className="dw-risky-desc">Replaces the system software on the phone.</span>
            </div>
            <button
              type="button"
              className="dw-risky-btn"
              disabled
              title="Not built in this version."
            >
              Flash
            </button>
          </div>
          <p className="dw-note">
            Wipe and flash are not built in this version. When they ship, each one always asks and never runs unseen.
          </p>
        </aside>
      </div>

      {mirrorOpen && !isSwitch && hasScreen && (
        <div className="dialog-backdrop" role="presentation">
          <div
            className="dw-mirror-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dw-mirror-title"
          >
            <header className="dw-mirror-head">
              <h2 id="dw-mirror-title" className="heading">
                {name} screen
              </h2>
              <button type="button" className="btn sm" onClick={() => setMirrorOpen(false)}>
                Close
              </button>
            </header>
            <div className="dw-mirror-body">
              <ScreenView serial={serial} name={name} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
