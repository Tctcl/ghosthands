import { MonitorIcon } from "./SetupIcons";

export function WelcomeStep() {
  return (
    <div className="setup-welcome">
      <div className="setup-unseen-card">
        <span className="setup-unseen-icon">
          <MonitorIcon size={18} />
        </span>
        <div className="setup-unseen-copy">
          <strong>Nothing acts on a device unseen</strong>
          <span className="small muted">Every tap, key press and command shows on screen while it happens.</span>
        </div>
      </div>
      <p className="setup-welcome-note">
        Setup takes about two minutes. You can skip any step and come back in Settings.
      </p>
    </div>
  );
}
