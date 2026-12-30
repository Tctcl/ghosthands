import { Icon } from "../Icons";
import { MonitorIcon } from "./SetupIcons";

const WELCOME_CARDS = [
  {
    id: "phones",
    icon: "phone",
    title: "Phones",
    text: "See and control Android phones from this PC.",
  },
  { id: "browsers", icon: "globe", title: "Browsers", text: "Let agents use a browser and the tabs you hand over." },
  { id: "computer", icon: "monitor", title: "This computer", text: "Let agents see and use apps with your mouse and keyboard." },
] as const;

export function WelcomeStep() {
  return (
    <div className="setup-welcome">
      <div className="setup-welcome-cards">
        {WELCOME_CARDS.map((card) => (
          <article key={card.id} className="setup-welcome-card">
            <span className="setup-welcome-icon" aria-hidden="true">
              <Icon name={card.icon} size="sm" />
            </span>
            <h2 className="setup-welcome-card-title">{card.title}</h2>
            <p className="setup-welcome-card-text">{card.text}</p>
          </article>
        ))}
      </div>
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
