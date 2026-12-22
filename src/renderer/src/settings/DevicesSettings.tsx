import { useCallback, useEffect, useState } from "react";
import {
  deviceColorValue,
  lastSeenText,
  shortenHardwareId,
  type DeviceLook,
  type DeviceLookEntry,
} from "../../../shared/looks.js";
import { Icon } from "../Icons";
import { AdbSettingsCard } from "../SettingsPanels";
import { DeviceIconGlyph } from "./DeviceIcon";
import { LookEditor } from "./LookEditor";
import type { DeviceLooksView } from "./useDeviceLooks";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function DevicesSettings({
  looks,
  now,
  adbError,
}: {
  looks: DeviceLooksView;
  now: number;
  adbError: string | undefined;
}) {
  const [pins, setPins] = useState<readonly string[]>([]);
  const [editing, setEditing] = useState<string>();
  const [savingLook, setSavingLook] = useState(false);
  const [pinFor, setPinFor] = useState<string>();
  const [pin, setPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string>();
  const [message, setMessage] = useState<string>();

  const loadPins = useCallback(async (): Promise<void> => {
    try {
      setPins(await window.ghosthands.savedDevicePins());
    } catch (cause) {
      setPinError(errorText(cause));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.savedDevicePins().then(
      (list) => {
        if (!cancelled) setPins(list);
      },
      (cause: unknown) => {
        if (!cancelled) setPinError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const pinnedSerials = (entry: DeviceLookEntry): string[] =>
    entry.serials.filter((serial) => pins.includes(serial));

  const removePin = async (entry: DeviceLookEntry): Promise<void> => {
    const serials = pinnedSerials(entry);
    if (serials.length === 0) return;
    setPinBusy(true);
    setPinError(undefined);
    setMessage(undefined);
    try {
      for (const serial of serials) {
        const result = await window.ghosthands.clearDevicePin(serial);
        if (!result.ok) {
          setPinError(result.error);
          return;
        }
      }
      setMessage(`Removed the saved PIN for ${entry.nickname}.`);
      await loadPins();
    } catch (cause) {
      setPinError(errorText(cause));
    } finally {
      setPinBusy(false);
    }
  };

  const savePin = async (entry: DeviceLookEntry): Promise<void> => {
    const serial = entry.serials[0];
    if (serial === undefined || pin.length < 4) return;
    setPinBusy(true);
    setPinError(undefined);
    setMessage(undefined);
    try {
      const result = await window.ghosthands.saveDevicePin({ serial, pin });
      if (!result.ok) {
        setPinError(result.error);
        return;
      }
      setPin("");
      setPinFor(undefined);
      setMessage(`Saved the PIN for ${entry.nickname}.`);
      await loadPins();
    } catch (cause) {
      setPinError(errorText(cause));
    } finally {
      setPinBusy(false);
    }
  };

  const saveLook = async (next: DeviceLook): Promise<boolean> => {
    setSavingLook(true);
    try {
      const ok = await looks.setLook(next);
      if (ok) setEditing(undefined);
      return ok;
    } finally {
      setSavingLook(false);
    }
  };

  return (
    <div className="settings-section">
      {looks.error !== undefined && (
        <p className="small error-text" role="alert">
          {looks.error}
        </p>
      )}
      {looks.loading && looks.entries.length === 0 ? (
        <p className="small muted">Reading remembered devices.</p>
      ) : looks.entries.length === 0 ? (
        <div className="settings-card">
          <p className="small muted">No devices remembered yet. Connect a phone to remember its look.</p>
        </div>
      ) : (
        <ul className="look-list">
          {looks.entries.map((entry) => {
            const pinned = pinnedSerials(entry);
            const serial = entry.serials[0];
            const isEditing = editing === entry.hardwareId;
            return (
              <li key={entry.hardwareId} className="look-row">
                <div className="look-row-main">
                  <span
                    className="look-tile"
                    style={{ color: deviceColorValue(entry.color) }}
                    aria-hidden="true"
                  >
                    <DeviceIconGlyph icon={entry.icon} />
                  </span>
                  <span
                    className="look-color-dot"
                    style={{ background: deviceColorValue(entry.color) }}
                    aria-hidden="true"
                  />
                  <div className="look-copy">
                    <div className="look-name">{entry.nickname}</div>
                    <div className="look-meta">
                      <span className="label">Hardware ID</span>
                      <code className="code look-hardware-id">{shortenHardwareId(entry.hardwareId)}</code>
                    </div>
                    <div className="look-seen small muted">
                      {lastSeenText(entry.lastSeen, now)}
                      {entry.connected ? " · Connected" : ""}
                    </div>
                  </div>
                  <div className="look-actions">
                    {pinned.length > 0 && (
                      <>
                        <span className="look-pin-chip">
                          <Icon name="shield" size="xs" /> PIN saved
                        </span>
                        <button
                          type="button"
                          className="link-button"
                          disabled={pinBusy}
                          onClick={() => void removePin(entry)}
                        >
                          Remove
                        </button>
                      </>
                    )}
                    {pinned.length === 0 && entry.connected && serial !== undefined && (
                      <button
                        type="button"
                        className="btn sm"
                        aria-expanded={pinFor === entry.hardwareId}
                        onClick={() => {
                          setPinFor(pinFor === entry.hardwareId ? undefined : entry.hardwareId);
                          setPin("");
                          setPinError(undefined);
                          setMessage(undefined);
                        }}
                      >
                        Save PIN
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn sm"
                      aria-expanded={isEditing}
                      onClick={() => {
                        setEditing(isEditing ? undefined : entry.hardwareId);
                        setPinFor(undefined);
                        setPinError(undefined);
                        setMessage(undefined);
                      }}
                    >
                      Edit look
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={pinBusy}
                      onClick={() => {
                        setPinError(undefined);
                        setMessage(undefined);
                        void looks.forget(entry.hardwareId);
                      }}
                    >
                      Forget
                    </button>
                  </div>
                </div>
                {pinFor === entry.hardwareId && serial !== undefined && (
                  <form
                    className="look-pin-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void savePin(entry);
                    }}
                  >
                    <label className="field">
                      <span className="label">Lock screen PIN for {entry.nickname}</span>
                      <input
                        className="input"
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={12}
                        value={pin}
                        disabled={pinBusy}
                        onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                      />
                    </label>
                    <div className="look-pin-actions">
                      <button
                        type="button"
                        className="btn sm"
                        disabled={pinBusy}
                        onClick={() => {
                          setPinFor(undefined);
                          setPin("");
                        }}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="btn sm primary" disabled={pinBusy || pin.length < 4}>
                        {pinBusy ? "Saving" : "Save PIN"}
                      </button>
                    </div>
                    <p className="small muted">
                      Stored encrypted on this PC and never shown again. It is never sent to agents or scripts.
                    </p>
                  </form>
                )}
                {isEditing && (
                  <LookEditor
                    key={entry.hardwareId}
                    look={{
                      hardwareId: entry.hardwareId,
                      nickname: entry.nickname,
                      icon: entry.icon,
                      color: entry.color,
                    }}
                    saving={savingLook}
                    onSave={saveLook}
                    onCancel={() => setEditing(undefined)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {message !== undefined && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
      {pinError !== undefined && (
        <p className="small error-text" role="alert">
          {pinError}
        </p>
      )}
      <p className="small muted">
        PINs are saved per device. They are stored on this PC and never shown again after you save them.
      </p>
      <AdbSettingsCard adbError={adbError} />
    </div>
  );
}
