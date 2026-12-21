import type { PermissionPrompt } from "../../shared/agents.js";

/** Asks the user before an agent sees or controls a device. Deny has focus, so Enter never grants by accident. */
export function PermissionDialog({ prompt, onAnswer }: { prompt: PermissionPrompt; onAnswer: (allow: boolean) => void }) {
  const view = prompt.capability === "view";
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="permission-title">
        <div className="dialog-agent">
          <span className="swatch" style={{ background: `var(--agent-${prompt.slot})` }} />
          <span className="label">{prompt.agentName}</span>
        </div>
        <h2 id="permission-title" className="heading">
          {view
            ? `${prompt.agentName} wants to see the screen of ${prompt.deviceName}`
            : `${prompt.agentName} wants to control ${prompt.deviceName}`}
        </h2>
        <p className="body">
          {view
            ? "It can take screenshots and read what's on the screen, until Ghosthands quits."
            : "It can tap, swipe, type and open apps, until Ghosthands quits. You'll see its cursor the whole time, and Ctrl+Alt+P pauses every agent."}
        </p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => onAnswer(false)} autoFocus>
            Deny
          </button>
          <button type="button" className="button primary" onClick={() => onAnswer(true)}>
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
