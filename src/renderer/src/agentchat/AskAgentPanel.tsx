import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { AcpAgentId, AcpAgentInfo } from "../../../shared/acp.js";
import { Icon } from "../Icons";
import { useDevices } from "../useDevices";
import {
  isActiveStatus,
  resolvePanels,
  slotColor,
  slotName,
  statusLabel,
  taskProgress,
} from "./task";
import { useAcpSession } from "./useAcpSession";
import { useDetectedAgents } from "./useDetectedAgents";
import "./agentchat.css";

function AskIcon() {
  return (
    <svg className="agentchat-ask-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 5.5h16v11H10l-4.5 3.5v-3.5H4z" />
    </svg>
  );
}

function AgentList({
  agents,
  selectedId,
  disabled,
  onSelect,
}: {
  agents: readonly AcpAgentInfo[];
  selectedId: AcpAgentId | undefined;
  disabled: boolean;
  onSelect: (id: AcpAgentId) => void;
}) {
  return (
    <ul className="agentchat-agents" role="radiogroup" aria-label="Agent">
      {agents.map((agent) => {
        const selectable = agent.installed && agent.supported !== false;
        const selected = selectedId === agent.id;
        const stateText = !agent.installed ? "not installed" : agent.supported === false ? "unsupported" : "detected";
        return (
          <li key={agent.id} className="agentchat-agent" data-selected={selected ? "true" : "false"}>
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              className="agentchat-agent-button"
              disabled={!selectable || disabled}
              onClick={() => onSelect(agent.id)}
            >
              <span
                className="agentchat-agent-dot"
                data-installed={selectable ? "true" : "false"}
                aria-hidden="true"
              />
              <span className="agentchat-agent-name">{agent.name}</span>
              <span
                className="agentchat-agent-state"
                data-installed={selectable ? "true" : "false"}
              >
                {stateText}
              </span>
              {selected && <Icon name="check" size="sm" className="agentchat-check" />}
            </button>
            {(!agent.installed || agent.supported === false) && (
              <a
                className="agentchat-install"
                href={agent.installHelpUrl}
                target="_blank"
                rel="noreferrer"
              >
                How to install
              </a>
            )}
            {agent.reason !== undefined && (
              <p className="agentchat-agent-reason small muted">{agent.reason}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The "Ask an agent" command-bar panel: agent picker, request field and running task card. */
export function AskAgentPanel({ onClose }: { onClose: () => void }) {
  const requestInputId = useId();
  const { agents, loading, error: detectError, refresh } = useDetectedAgents();
  const { session, message, thought, paused, error: sessionError, run, stop, togglePause } =
    useAcpSession();
  const deviceResult = useDevices();
  const devices = deviceResult?.ok === true ? deviceResult.devices : [];
  const [selectedAgentId, setSelectedAgentId] = useState<AcpAgentId | undefined>(undefined);
  const [request, setRequest] = useState("");
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const alive = useRef(true);
  const activeSessionId = useRef<string | undefined>(undefined);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Closing or unmounting the panel stops the agent so nothing runs unseen.
  useEffect(() => {
    activeSessionId.current = session?.sessionId;
  }, [session?.sessionId]);
  useEffect(
    () => () => {
      const id = activeSessionId.current;
      if (id !== undefined) void window.ghosthands.acp.stop(id).catch(() => undefined);
    },
    [],
  );

  const chosen = selectedAgentId === undefined ? undefined : agents.find((agent) => agent.id === selectedAgentId);
  const availableAgents = agents.filter((agent) => agent.installed && agent.supported !== false);
  const selectedAgent =
    chosen !== undefined && chosen.installed && chosen.supported !== false
      ? chosen
      : (availableAgents.find((agent) => agent.id === "opencode") ?? availableAgents[0] ?? agents[0]);
  const selectedId = selectedAgent?.id;
  const selectedAvailable = selectedAgent !== undefined && selectedAgent.installed && selectedAgent.supported !== false;
  const busy = session !== undefined && isActiveStatus(session.status);
  const availableCount = agents.filter((agent) => agent.installed && agent.supported !== false).length;
  const canRun = selectedAvailable && request.trim() !== "" && !busy && !sending;
  const shownError = localError ?? sessionError;

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy || sending) return;
    if (selectedAgent === undefined || !selectedAvailable) {
      setLocalError("Install an agent, then try again.");
      return;
    }
    const text = request.trim();
    if (text === "") {
      setLocalError("Write a request for the agent.");
      return;
    }
    setLocalError(undefined);
    setSending(true);
    void run(selectedAgent.id, text).finally(() => {
      if (alive.current) setSending(false);
    });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose();
  };

  const progress = session === undefined ? undefined : taskProgress(session);
  const panels = session === undefined ? [] : resolvePanels(session, devices);
  const statusText = progress?.statusText;
  const sessionRequest = session?.request.trim() === "" ? "Starting the agent" : session?.request;

  return (
    <section className="agentchat-panel" aria-label="Ask an agent" onKeyDown={handleKeyDown}>
      <header className="agentchat-head">
        <span className="agentchat-chip">
          <AskIcon />
          Ask an agent
        </span>
        <span className="agentchat-sub">Describe a task for an agent</span>
        <kbd className="agentchat-kbd">Ctrl K</kbd>
      </header>

      <div className="agentchat-body">
        <section className="agentchat-section" aria-label="Agent">
          <div className="agentchat-section-head">
            <span className="label">Agent</span>
            {!loading && availableCount === 0 && agents.length > 0 && (
              <button type="button" className="btn link-muted" onClick={refresh}>
                Check again
              </button>
            )}
          </div>
          {loading && agents.length === 0 ? (
            <p className="hint agentchat-loading">Checking installed agents.</p>
          ) : (
            <AgentList
              agents={agents}
              selectedId={selectedId}
              disabled={busy || sending}
              onSelect={(id) => {
                setSelectedAgentId(id);
                setLocalError(undefined);
              }}
            />
          )}
          {!loading && agents.length > 0 && availableCount === 0 && (
            <p className="hint">
              No agent is installed yet. Use How to install for one you want, then check again.
            </p>
          )}
          {detectError !== undefined && (
            <p className="small agentchat-error" role="alert">
              {detectError}
            </p>
          )}
        </section>

        <form className="agentchat-form" onSubmit={submit}>
          <label htmlFor={requestInputId} className="label agentchat-label">
            Request
          </label>
          <textarea
            id={requestInputId}
            className="agentchat-request"
            rows={2}
            maxLength={20_000}
            placeholder="Describe a task for an agent"
            value={request}
            onChange={(event) => {
              setRequest(event.target.value);
              if (localError !== undefined) setLocalError(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canRun) event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="agentchat-form-row">
            <span className="hint">Enter runs the request. Shift+Enter adds a line.</span>
            <button type="submit" className="btn primary sm" disabled={!canRun}>
              Run
            </button>
          </div>
        </form>

        {sending && (session === undefined || session.status === "ready") && (
          <p className="small muted agentchat-starting" role="status">
            Starting {selectedAgent?.name ?? "the agent"}.
          </p>
        )}
        {shownError !== undefined && (
          <p className="small agentchat-error" role="alert">
            {shownError}
          </p>
        )}

        {session !== undefined && progress !== undefined && (
          <section className="agentchat-task" aria-label="Running task" data-status={session.status}>
            <div className="agentchat-task-head">
              <span className="agentchat-task-icon" data-active={isActiveStatus(session.status) ? "true" : "false"}>
                {isActiveStatus(session.status) ? (
                  <span className="agentchat-spinner" aria-hidden="true" />
                ) : (
                  <Icon name={session.status === "error" ? "x" : "check"} size="sm" />
                )}
              </span>
              <h3 className="agentchat-task-title">{sessionRequest}</h3>
              <span className="agentchat-status-chip" data-status={session.status}>
                {statusLabel(session.status)}
              </span>
            </div>

            <div className="agentchat-progress-line">
              <span>{progress.total > 0 ? `Step ${progress.step} of ${progress.total}` : "Status"}</span>
              <span className="agentchat-status-text" aria-live="polite">
                {statusText}
              </span>
            </div>
            <div
              className="agentchat-bar"
              role="progressbar"
              aria-label="Task progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
            >
              <span style={{ width: `${progress.percent}%` }} />
            </div>

            {message === "" && thought !== "" && (
              <p className="small muted agentchat-thought">{thought}</p>
            )}
            {message !== "" && (
              <div className="agentchat-transcript" aria-live="polite">
                {message}
              </div>
            )}

            <div className="agentchat-panels-line">
              <span className="agentchat-row-label">Panels</span>
              <div className="agentchat-panels">
                {panels.length === 0 ? (
                  <span className="small muted">No panels yet</span>
                ) : (
                  panels.map((panel) => (
                    <span key={panel} className="agentchat-panel-chip">
                      <Icon name="phone" size="xs" />
                      {panel}
                    </span>
                  ))
                )}
              </div>
              <div className="agentchat-cursor-meta">
                <span className="agentchat-row-label">Cursor</span>
                <span className="agentchat-cursor">
                  <span
                    className="agentchat-swatch"
                    style={{ background: slotColor(session.slot) }}
                    aria-hidden="true"
                  />
                  <span>{slotName(session.slot)}</span>
                </span>
              </div>
            </div>

            <div className="agentchat-task-foot">
              <div className="agentchat-task-actions">
                <button
                  type="button"
                  className={`btn sm${paused ? " active" : ""}`}
                  aria-pressed={paused}
                  data-usage={paused ? "resume-all" : "pause-all"}
                  title="Pause all agents (Ctrl+Alt+P)"
                  onClick={() => void togglePause()}
                >
                  <Icon name={paused ? "play" : "pause"} size="sm" />
                  {paused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  className="btn sm agentchat-stop"
                  onClick={() => void stop()}
                >
                  <span className="agentchat-stop-square" aria-hidden="true" />
                  Stop
                </button>
              </div>
              <span className="agentchat-task-agent">{session.agentName}</span>
            </div>
          </section>
        )}

      </div>
    </section>
  );
}
