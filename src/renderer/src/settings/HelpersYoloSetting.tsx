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
      <label className="ac-choice">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        Agents in YOLO may use helpers they wrote without asking
      </label>
      <p className="small muted">
        A helper can never do more than the agent itself may do, but you haven't read its code.
      </p>
    </div>
  );
}
