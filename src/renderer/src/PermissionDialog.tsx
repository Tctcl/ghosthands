import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";

/** Asks the user before an agent sees or controls a device. Deny has focus, so Enter never grants by accident. */
export function PermissionDialog({
  prompt,
  onAnswer,
}: {
  prompt: PermissionPrompt;
  onAnswer: (answer: PermissionAnswer) => void;
}) {
  const { title, body } = promptCopy(prompt);
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="permission-title">
        <div className="dialog-agent">
          <span className="swatch" style={{ background: `var(--agent-${prompt.slot})` }} />
          <span className="label">{prompt.agentName}</span>
          {prompt.verified === true && <span className="chip label">verified</span>}
        </div>
        <h2 id="permission-title" className="heading">
          {title}
        </h2>
        <p className="body">{body}</p>
        <p className="small muted">Always allow remembers this for this device until you revoke it in the Agents card.</p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => onAnswer("deny")} autoFocus>
            Deny
          </button>
          <button type="button" className="button primary" onClick={() => onAnswer("allow")}>
            Allow
          </button>
          <button type="button" className="button" onClick={() => onAnswer("always")}>
            Always allow for this device
          </button>
        </div>
      </div>
    </div>
  );
}

function promptCopy(prompt: PermissionPrompt): { readonly title: string; readonly body: string } {
  switch (prompt.capability) {
    case "view":
      return {
        title: `${prompt.agentName} wants to see the screen of ${prompt.deviceName}`,
        body: "It can take screenshots and read what's on the screen. Allow lasts until Ghosthands quits.",
      };
    case "control":
      return {
        title: `${prompt.agentName} wants to control ${prompt.deviceName}`,
        body: "It can tap, swipe, type and open apps. Allow lasts until Ghosthands quits. You'll see its cursor the whole time, and Ctrl+Alt+P pauses every agent.",
      };
    case "front_camera":
    case "back_camera":
      return {
        title: `${prompt.agentName} wants to use the ${prompt.capability === "front_camera" ? "front" : "back"} camera of ${prompt.deviceName}`,
        body: "It can start a camera stream from the phone. Allow lasts until Ghosthands quits. You'll see a live badge while the camera is in use, and Ctrl+Alt+P pauses every agent.",
      };
    case "mic":
      return {
        title: `${prompt.agentName} wants to use the microphone of ${prompt.deviceName}`,
        body: "It can record audio from the phone's microphone. Allow lasts until Ghosthands quits. You'll see a live badge while the microphone is in use, and Ctrl+Alt+P pauses every agent.",
      };
    case "device_audio":
      return {
        title: `${prompt.agentName} wants to listen to audio from ${prompt.deviceName}`,
        body: "It can record the phone's audio. Allow lasts until Ghosthands quits. You'll see a live badge while audio is in use, and Ctrl+Alt+P pauses every agent.",
      };
    case "clipboard":
      return {
        title: `${prompt.agentName} wants to use the clipboard of ${prompt.deviceName}`,
        body: "It can read and change the phone's clipboard, never your PC's. Allow lasts until Ghosthands quits.",
      };
  }
}
