import type { UsageCategory, UsageSettings } from "../../../shared/usage/index.js";
import { SHARING_GROUPS, SHARING_LEVELS, selectedLevel, settingsForGroup, settingsForLevel } from "./sharingSettings";

export interface SharingWhatCardProps {
  readonly settings: UsageSettings;
  readonly disabled: boolean;
  readonly onSave: (next: UsageSettings) => void;
}

/** The three levels as one segmented control, then one switch per group. Any change answers the question. */
export function SharingWhatCard({ settings, disabled, onSave }: SharingWhatCardProps) {
  const level = selectedLevel(settings);
  const setGroup = (group: UsageCategory, on: boolean): void => onSave(settingsForGroup(settings, group, on));

  return (
    <div className="settings-card">
      <h3 className="label">What you share</h3>
      <div className="segmented usage-levels-segmented" role="group" aria-label="How much to share">
        {SHARING_LEVELS.map((option) => (
          <button
            key={option.level}
            type="button"
            aria-pressed={level === option.level}
            disabled={disabled}
            title={option.description}
            onClick={() => {
              if (level !== option.level) onSave(settingsForLevel(settings, option.level));
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      {level === undefined && <p className="small muted">Your own choice</p>}
      <ul className="usage-group-list">
        {SHARING_GROUPS.map((group) => (
          <li key={group.id}>
            <label className="switch-row">
              <span className="switch-copy">
                <span className="switch-title">{group.label}</span>
                <span className="switch-sub">{group.description}</span>
              </span>
              <input
                className="switch-input"
                type="checkbox"
                checked={settings.categories[group.id]}
                disabled={disabled}
                onChange={(event) => setGroup(group.id, event.target.checked)}
              />
              <span className="switch" />
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
