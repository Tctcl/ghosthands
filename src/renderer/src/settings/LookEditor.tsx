import { useState } from "react";
import {
  DEVICE_COLOR_IDS,
  DEVICE_ICONS,
  DEVICE_ICON_LABELS,
  DEVICE_COLOR_LABELS,
  deviceColorValue,
  type DeviceColor,
  type DeviceIcon,
  type DeviceLook,
} from "../../../shared/looks.js";
import { Icon } from "../Icons";
import { DeviceIconGlyph } from "./DeviceIcon";

/** Small editor for a device's nickname, icon and colour. Changes apply on Save look. */
export function LookEditor({
  look,
  saving = false,
  onSave,
  onCancel,
}: {
  look: DeviceLook;
  saving?: boolean;
  onSave: (look: DeviceLook) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [nickname, setNickname] = useState(look.nickname);
  const [icon, setIcon] = useState<DeviceIcon>(look.icon);
  const [color, setColor] = useState<DeviceColor>(look.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (): Promise<void> => {
    const trimmed = nickname.trim();
    if (trimmed === "") {
      setError("Enter a nickname.");
      return;
    }
    if (trimmed.length > 48) {
      setError("Keep the nickname to 48 characters.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const ok = await onSave({ ...look, nickname: trimmed, icon, color });
      if (ok) onCancel();
      else setError("Could not save the device look. Try again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const disabled = saving || busy;

  return (
    <div className="look-editor" role="group" aria-label={`Device look for ${look.nickname}`}>
      <div className="look-editor-head">
        <span className="look-editor-title">
          <span className="label">Device look</span>
        </span>
        <code className="code look-editor-id">{look.hardwareId}</code>
      </div>
      <label className="field">
        <span className="label">Nickname</span>
        <input
          className="input"
          type="text"
          maxLength={48}
          value={nickname}
          disabled={disabled}
          autoFocus
          onChange={(event) => {
            setNickname(event.target.value);
            setError(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
        />
      </label>
      <div className="field">
        <span className="label">Icon</span>
        <div className="look-icon-grid" role="group" aria-label="Icon">
          {DEVICE_ICONS.map((entry) => (
            <button
              key={entry}
              type="button"
              className="look-icon-btn"
              aria-label={DEVICE_ICON_LABELS[entry]}
              aria-pressed={icon === entry}
              title={DEVICE_ICON_LABELS[entry]}
              disabled={disabled}
              style={{ color: deviceColorValue(color) }}
              onClick={() => setIcon(entry)}
            >
              <DeviceIconGlyph icon={entry} />
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="label">Colour</span>
        <div className="look-color-row" role="group" aria-label="Colour">
          {DEVICE_COLOR_IDS.map((entry) => (
            <button
              key={entry}
              type="button"
              className="look-color-btn"
              aria-label={`${DEVICE_COLOR_LABELS[entry]} colour`}
              aria-pressed={color === entry}
              title={DEVICE_COLOR_LABELS[entry]}
              disabled={disabled}
              style={{ background: deviceColorValue(entry) }}
              onClick={() => setColor(entry)}
            >
              {color === entry && <Icon name="check" size="xs" />}
            </button>
          ))}
        </div>
      </div>
      <p className="small muted">
        Remembered by hardware ID. It comes back the same over USB and Wi-Fi.
      </p>
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
      <div className="look-editor-actions">
        <button type="button" className="btn sm" disabled={disabled} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" disabled={disabled || nickname.trim() === ""} onClick={() => void save()}>
          {busy || saving ? "Saving" : "Save look"}
        </button>
      </div>
    </div>
  );
}
