import mark from "./assets/mark.svg";
import { ModeSwitch } from "./ModeSwitch";
import type { Mode } from "./modes";

export function TopBar({
  mode,
  onModeChange,
  paused,
  onTogglePause,
}: {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  paused: boolean;
  onTogglePause: () => void;
}) {
  return (
    <header className="topbar">
      <div className="brand">
        <img src={mark} alt="" />
        <span>Ghosthands</span>
      </div>
      <ModeSwitch mode={mode} onChange={onModeChange} />
      <button
        type="button"
        className={paused ? "button pause active" : "button pause"}
        aria-pressed={paused}
        onClick={onTogglePause}
      >
        {paused ? "Resume agents" : "Pause agents"} <span className="code muted">Ctrl+Alt+P</span>
      </button>
    </header>
  );
}
