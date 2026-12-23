import { useState } from "react";
import type { SendInterval, UsageSettings } from "../../../shared/usage/index.js";
import type { UsageController } from "./useUsage";
import { SharedRunsCard } from "./SharedRunsCard";
import { SHARING_INTERVALS, canChooseInterval, settingsForInterval } from "./sharingSettings";
import { SharingWhatCard } from "./SharingWhatCard";
import "./usage.css";

/** The Sharing page: what is shared, when it is sent, and what was sent. Every change saves at once. */
export function SharingSettings({ usage }: { readonly usage: UsageController }) {
  const [saving, setSaving] = useState(false);
  const state = usage.state;
  if (state === undefined) return <p className="small muted">Reading sharing settings.</p>;

  const settings = state.settings;
  const save = async (next: UsageSettings): Promise<void> => {
    setSaving(true);
    await usage.save(next);
    setSaving(false);
  };
  const chooseInterval = (interval: SendInterval): void => {
    if (interval !== settings.interval) void save(settingsForInterval(settings, interval));
  };
  const intervalOpen = canChooseInterval(settings);

  return (
    <div className="settings-section usage-section">
      <SharingWhatCard settings={settings} disabled={saving} onSave={(next) => void save(next)} />

      <div className="settings-card">
        <h3 className="label">When to send</h3>
        <div className="segmented" role="group" aria-label="When to send">
          {SHARING_INTERVALS.map((option) => (
            <button
              key={option.interval}
              type="button"
              aria-pressed={settings.interval === option.interval}
              disabled={saving || !intervalOpen}
              onClick={() => chooseInterval(option.interval)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {!intervalOpen && <p className="small muted">Choose something to share first.</p>}
      </div>

      <SharedRunsCard usage={usage} sharedRuns={state.sharedRuns} lastSentAt={state.lastSentAt} />

      <p className="small muted usage-closing">
        Runs are deleted from the server after 90 days. Each app start gets a new random code. The code of the
        run before is never sent with it.
      </p>
      {usage.error !== undefined && (
        <p className="small error-text" role="alert">
          {usage.error}
        </p>
      )}
    </div>
  );
}
