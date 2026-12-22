import { Icon } from "../Icons";
import { MonitorIcon } from "./SetupIcons";

export function WelcomeStep({ onConnect }: { readonly onConnect: () => void }) {
  return (
    <div className="setup-welcome">
      <h2 className="setup-welcome-title">One canvas for your phones and Switch.</h2>
      <p className="setup-welcome-body">
        See every screen, send taps and keys, and let agents help only where you can watch.
      </p>
      <div className="setup-unseen-card">
        <span className="setup-unseen-icon">
          <MonitorIcon size={18} />
        </span>
        <div className="setup-unseen-copy">
          <strong>Nothing acts on a device unseen</strong>
          <span className="small muted">Every tap, key press and command shows on screen while it happens.</span>
        </div>
      </div>
      <button type="button" className="btn primary setup-cta" onClick={onConnect}>
        <Icon name="plug" size="sm" />
        Connect a device
      </button>
      <p className="setup-welcome-note">You can skip any step and come back in Settings.</p>
    </div>
  );
}
