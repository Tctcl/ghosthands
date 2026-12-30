import { useState } from "react";
import type { AgentsState } from "../../../shared/agents.js";

/** The user's switch for letting agents in YOLO use helpers they wrote without a separate OK. */
export function HelpersYoloSetting({
  checked,
  disabled,
  onChange,
}: {
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <div className="settings-card">
      <h3 className="label">Helpers from YOLO agents</h3>
      <label className="switch-row">
        <span className="switch-copy">
          <span className="switch-title">Agents in YOLO may use helpers they wrote without asking</span>
          <span className="switch-sub">
            A helper can never do more than the agent itself may do, but you haven't read its code.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch" />
      </label>
    </div>
  );
}

/** The switch wired to the hub, for the early settings on the Agents page. */
export function HelpersYoloCard({ state }: { readonly state: AgentsState | undefined }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();

  const change = async (on: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await window.ghosthands.setHelpersInYolo(on);
      setMessage(on ? "Agents in YOLO may now use helpers they write." : "Helpers allowed by YOLO wait for your OK again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <HelpersYoloSetting
        checked={state?.levels?.helpersInYolo === true}
        disabled={state === undefined || busy}
        onChange={(on) => void change(on)}
      />
      {message !== undefined && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
