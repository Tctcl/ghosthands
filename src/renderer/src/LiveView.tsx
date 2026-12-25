import { useEffect, useState } from "react";
import type { ActivityEntry, AgentsState, PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { withAppNames } from "../../shared/app-names.js";
import { displayName, type Device } from "../../shared/devices.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { Icon } from "./Icons";
import { PermissionDialog } from "./PermissionDialog";
import { ScreenView } from "./ScreenView";
import { readableAction } from "./timeline";
import { useAppNames } from "./useAppNames";

interface Stage {
  readonly serial: string;
  readonly display: string;
}

/**
 * The small window for watching an agent work without the full app: the phone's screen, what the
 * agent does now, pause, and the way into the full app. It takes no input for the phone.
 */
export function LiveView() {
  const [state, setState] = useState<AgentsState>();
  const [stage, setStage] = useState<Stage>();
  const [entry, setEntry] = useState<ActivityEntry>();
  const [prompts, setPrompts] = useState<readonly PermissionPrompt[]>([]);
  const [devices, setDevices] = useState<readonly Device[]>([]);
  const names = useAppNames();

  useEffect(() => {
    document.title = "Ghosthands live view";
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      switch (event.kind) {
        case "state":
          setState(event.state);
          break;
        case "activity":
          setEntry(event.entry);
          break;
        case "permission":
          setPrompts((list) => [...list, event.prompt]);
          break;
        case "permissionDone":
          setPrompts((list) => list.filter((prompt) => prompt.id !== event.id));
          break;
        // Only once an agent may use the phone. Asking alone must not start its screen.
        case "openScreen":
          follow(event.serial, event.display);
          break;
        case "action":
          follow(event.action.serial, event.action.display ?? MAIN_DISPLAY);
          break;
        case "closeScreen":
          setStage((now) => (now?.serial === event.serial && now.display === event.display ? undefined : now));
          break;
        default:
          break;
      }
    });
    const follow = (serial: string, display: string): void =>
      setStage((now) => (now?.serial === serial && now.display === display ? now : { serial, display }));
    void window.ghosthands.agentsState().then(setState);
    return unsubscribe;
  }, []);

  const serial = stage?.serial;
  useEffect(() => {
    if (serial === undefined) return;
    void window.ghosthands.listDevices().then(
      (result) => {
        if (result.ok) setDevices(result.devices);
      },
      () => undefined,
    );
  }, [serial]);

  const device = devices.find((item) => item.serial === serial);
  const name = device === undefined ? "Ghosthands" : displayName(device);
  const paused = state?.paused === true;
  const prompt = prompts[0];
  const answer = (id: string, reply: PermissionAnswer): void => {
    window.ghosthands.answerPermission(id, reply);
    setPrompts((list) => list.filter((item) => item.id !== id));
  };

  return (
    <div className="live-shell">
      <header className="live-head">
        <span className="live-name">{name}</span>
        <button type="button" className="icon-btn sm" aria-label="Pause agents and close" title="Pause agents and close" onClick={() => void window.ghosthands.closeLiveView()}>
          <Icon name="x" size="sm" />
        </button>
      </header>
      <main className="live-stage" aria-label={`Screen of ${name}`} inert>
        {stage === undefined ? (
          <p className="small muted">The phone's screen shows here.</p>
        ) : (
          <ScreenView key={`${stage.serial} ${stage.display}`} serial={stage.serial} display={stage.display} name={name} keepSessionOnUnmount />
        )}
      </main>
      <footer className="live-foot">
        <p className="live-now small" role="status">
          {paused ? (
            <span>All agents are paused.</span>
          ) : entry === undefined ? (
            <span>Waiting for the agent's first step.</span>
          ) : (
            <>
              <span className="code" style={{ color: `var(--agent-${entry.slot})` }}>
                {entry.agentName}
              </span>
              <span>{withAppNames(readableAction(entry), names)}</span>
            </>
          )}
        </p>
        <div className="live-actions">
          <button type="button" className={paused ? "btn sm primary" : "btn sm"} aria-pressed={paused} onClick={() => void window.ghosthands.setPaused(!paused)}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="btn sm" onClick={() => void window.ghosthands.openFullApp()}>
            Open full app
          </button>
        </div>
      </footer>
      {prompt !== undefined && <PermissionDialog prompt={prompt} onAnswer={(reply) => answer(prompt.id, reply)} />}
    </div>
  );
}
