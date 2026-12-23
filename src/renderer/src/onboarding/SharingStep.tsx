import { useState } from "react";
import { DEFAULT_USAGE_SETTINGS, type UsageLevel } from "../../../shared/usage/index.js";
import type { UsageController } from "../usage/useUsage";
import { SHARING_GROUPS, SHARING_LEVELS, settingsForLevel } from "../usage/sharingSettings";
import "../usage/usage.css";

export interface SharingStepProps {
  readonly usage: UsageController;
  /** Called after a level was saved. Not called when saving failed. */
  readonly onChosen: () => void;
}

/** Setup step: one of three levels, none preselected. Choosing a level saves it and goes on. */
export function SharingStep({ usage, onChosen }: SharingStepProps) {
  const [busy, setBusy] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const settings = usage.state?.settings ?? DEFAULT_USAGE_SETTINGS;

  const choose = async (level: UsageLevel): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const saved = await usage.save(settingsForLevel(settings, level));
    setBusy(false);
    if (saved) onChosen();
  };

  return (
    <div className="usage-step">
      <p className="usage-step-lead">
        Ghosthands can send its maker how the app is used, so problems get fixed. You choose. You can change it any
        time in Settings.
      </p>

      <div className="usage-levels" role="group" aria-label="How much to share">
        {SHARING_LEVELS.map((option) => (
          <button
            key={option.level}
            type="button"
            className="btn usage-level"
            disabled={busy}
            onClick={() => void choose(option.level)}
          >
            <span className="usage-level-label">{option.label}</span>
            <span className="usage-level-sub">{option.description}</span>
          </button>
        ))}
      </div>

      <p className="usage-step-never">
        Never sent: what is on your screens, what you type, names, files or serial numbers.
      </p>

      <button
        type="button"
        className="btn link-muted usage-groups-toggle"
        aria-expanded={groupsOpen}
        aria-controls="usage-groups"
        onClick={() => setGroupsOpen((open) => !open)}
      >
        See what each group contains
      </button>
      {groupsOpen && (
        <ul id="usage-groups" className="usage-groups">
          {SHARING_GROUPS.map((group) => (
            <li key={group.id}>
              <strong>{group.label}.</strong> {group.description}
            </li>
          ))}
        </ul>
      )}

      {usage.error !== undefined && (
        <p className="small error-text" role="alert">
          {usage.error}
        </p>
      )}
    </div>
  );
}
