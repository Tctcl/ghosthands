import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import type { AcpAgentId, AcpSessionStatus } from "../../../shared/acp.js";
import { Icon } from "../Icons";
import { useDevices } from "../useDevices";
import { AgentPermissionPrompt } from "./AgentPermissionPrompt";
import { AgentMarkdown } from "./AgentMarkdown";
import { agentBlockedTitle, chatAgentFor, isUsable } from "./chooseAgent";
import { isActiveStatus, resolvePanels, slotColor, statusLabel, taskProgress } from "./task";
import type { AcpPermissionsView } from "./useAcpPermissions";
import type { AcpSessionView } from "./useAcpSession";
import { useDetectedAgents } from "./useDetectedAgents";
import "./agentchat.css";

/** Something to ask from outside the sidebar, such as a shortcut. A new id sends it once. */
export interface AskRequest {
  readonly id: number;
  readonly text: string;
}

function endedNote(status: AcpSessionStatus, error: string | undefined): string | undefined {
  if (status === "error") return error ?? "The agent stopped with an error.";
  if (status === "cancelled" || status === "stopped") return "Stopped.";
  return undefined;
}

/**
 * The agent chat at the right edge, next to whatever page is open. Closing it only hides it: the agent's work
 * stays visible as its cursor, in the activity list and as a mark on the Agents button.
 */
export function AgentSidebar({
  hidden,
  chat,
  permissions,
  chosenAgent,
  ask,
  onAskTaken,
  pauseKeys,
  inputRef,
  onOpenSettings,
  onClose,
}: {
  readonly hidden: boolean;
  readonly chat: AcpSessionView;
  readonly permissions: AcpPermissionsView;
  readonly chosenAgent: AcpAgentId | null;
  readonly ask: AskRequest | undefined;
  readonly onAskTaken: () => void;
  readonly pauseKeys: string;
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly onOpenSettings: () => void;
  readonly onClose: () => void;
}) {
  const inputId = useId();
  const { agents, loading, error: detectError, refresh } = useDetectedAgents();
  const { history, session, message, thought, paused, error, run, stop, reset, togglePause } = chat;
  const result = useDevices();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const logRef = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  const agent = chatAgentFor(agents, chosenAgent);
  const usable = agent !== undefined && isUsable(agent);
  const blockedTitle = agentBlockedTitle(agent);
  const busy = sending || (session !== undefined && isActiveStatus(session.status));
  const empty = history.length === 0 && session === undefined;
  const agentId = usable ? agent.id : undefined;

  const send = useCallback(
    async (text: string): Promise<void> => {
      if (agentId === undefined) return;
      atEnd.current = true;
      setProblem(undefined);
      setSending(true);
      await run(agentId, text);
      setSending(false);
    },
    [agentId, run],
  );

  const taken = useRef<number>(undefined);
  useEffect(() => {
    if (ask === undefined || loading || taken.current === ask.id) return;
    taken.current = ask.id;
    onAskTaken();
    // Work in progress is never interrupted by a shortcut: the request waits in the box instead.
    void Promise.resolve().then(() => {
      if (busy || agentId === undefined) setDraft(ask.text);
      else void send(ask.text);
    });
  }, [ask, loading, busy, agentId, send, onAskTaken]);

  // Follow the answer, unless the user scrolled up to read something.
  useEffect(() => {
    const log = logRef.current;
    if (log !== null && atEnd.current) log.scrollTop = log.scrollHeight;
  }, [history, session, message, thought, permissions.permissions, hidden]);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || busy) return;
    if (!usable) {
      setProblem("Choose an installed agent in settings first.");
      return;
    }
    setDraft("");
    void send(text);
  };

  const progress = session === undefined ? undefined : taskProgress(session);
  const active = session !== undefined && isActiveStatus(session.status);
  const panels = session === undefined ? [] : resolvePanels(session, result?.ok === true ? result.devices : []);
  const note = session === undefined ? undefined : endedNote(session.status, session.error);
  // An error of the last request already shows under it.
  const shownError = problem ?? (error !== undefined && error === session?.error ? undefined : error) ?? detectError;

  return (
    <aside className="agent-sidebar" aria-label="Agent chat" hidden={hidden}>
      <header className="agent-side-head">
        <span
          className="agent-side-dot"
          style={{ background: session === undefined ? "var(--muted)" : slotColor(session.slot) }}
          aria-hidden="true"
        />
        <h2 className="agent-side-title">{agent?.name ?? "Agent"}</h2>
        {session !== undefined && (
          <span className="agentchat-status-chip" data-status={session.status}>
            {paused && active ? "Paused" : statusLabel(session.status)}
          </span>
        )}
        <button
          type="button"
          className="icon-btn sm agent-side-first"
          aria-label="New chat"
          title="New chat. Ends the agent and empties this one."
          disabled={empty}
          onClick={() => void reset()}
        >
          <Icon name="plus" size="sm" />
        </button>
        <button type="button" className="icon-btn sm" aria-label="Agent settings" title="Agent settings" onClick={onOpenSettings}>
          <Icon name="sliders" size="sm" />
        </button>
        <button type="button" className="icon-btn sm" aria-label="Hide agent chat" title="Hide. The agent keeps working." onClick={onClose}>
          <Icon name="x" size="sm" />
        </button>
      </header>

      <div
        ref={logRef}
        className="agent-side-log"
        onScroll={(event) => {
          const log = event.currentTarget;
          atEnd.current = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
        }}
      >
        {empty && !loading && usable && (
          <div className="agent-side-empty">
            <strong>What should {agent.name} do?</strong>
            <span>It can see and use your connected devices. It asks before it does something new.</span>
          </div>
        )}
        {empty && !loading && !usable && (
          <div className="agent-side-empty">
            <strong>{blockedTitle}</strong>
            <span>
              {agent === undefined
                ? "Install one, such as OpenCode, then check again."
                : (agent.reason ?? "It isn't installed on this PC. Install it, or choose another agent.")}
            </span>
            <span className="agent-side-actions">
              <button type="button" className="btn sm primary" onClick={onOpenSettings}>
                Agent settings
              </button>
              <button type="button" className="btn sm" onClick={refresh}>
                Check again
              </button>
            </span>
          </div>
        )}

        {history.map((turn, index) => (
          <div key={turn.key} className="agent-side-turn">
            <p className="agent-side-request">{turn.request}</p>
            {turn.message !== "" && (
              <div className="agent-side-answer">
                <AgentMarkdown text={turn.message} />
              </div>
            )}
            {endedNote(turn.status, turn.error) !== undefined && (
              <p className="agent-side-note">{endedNote(turn.status, turn.error)}</p>
            )}
            {turn.forgotten && history[index + 1]?.forgotten !== true && (
              <p className="agent-side-restart">The agent was started again and doesn't remember the above.</p>
            )}
          </div>
        ))}

        {session !== undefined && progress !== undefined && session.request.trim() !== "" && (
          <div className="agent-side-turn">
            <p className="agent-side-request">{session.request}</p>
            {session.plan.length > 0 && (
              <ol className="agent-side-plan" aria-label="Plan">
                {session.plan.map((entry, index) => (
                  <li key={`${index}-${entry.content}`} data-status={entry.status}>
                    <span className="agent-side-mark" aria-hidden="true">
                      {entry.status === "completed" && <Icon name="check" size="xs" />}
                    </span>
                    {entry.content}
                  </li>
                ))}
              </ol>
            )}
            {session.toolCalls.length > 0 && (
              <details className="agent-side-steps">
                <summary>
                  {session.toolCalls.length} {session.toolCalls.length === 1 ? "action" : "actions"}
                  {panels.length > 0 && ` on ${panels.join(", ")}`}
                </summary>
                <ul>
                  {session.toolCalls.map((call) => (
                    <li key={call.toolCallId}>{call.title}</li>
                  ))}
                </ul>
              </details>
            )}
            {message !== "" && (
              <div className="agent-side-answer" aria-live="polite">
                <AgentMarkdown text={message} />
              </div>
            )}
            {active && (
              <p className="agent-side-working" role="status">
                <span className="agentchat-spinner" aria-hidden="true" />
                <span>{message === "" && thought !== "" ? thought : progress.statusText}</span>
              </p>
            )}
            {note !== undefined && (
              <p className={session.status === "error" ? "agent-side-note is-error" : "agent-side-note"}>{note}</p>
            )}
          </div>
        )}
        {sending && (session === undefined || session.request.trim() === "") && (
          <p className="agent-side-working" role="status">
            <span className="agentchat-spinner" aria-hidden="true" />
            <span>Starting {agent?.name ?? "the agent"}</span>
          </p>
        )}

        {permissions.permissions.map((request) => (
          <AgentPermissionPrompt key={request.requestId} request={request} onRespond={permissions.respondPermission} />
        ))}
      </div>

      <form className="agent-side-form" onSubmit={submit}>
        {shownError !== undefined && (
          <p className="small agentchat-error" role="alert">
            {shownError}
          </p>
        )}
        <label htmlFor={inputId} className="sr-only">
          Ask the agent
        </label>
        <textarea
          id={inputId}
          ref={inputRef}
          className="agentchat-request"
          rows={3}
          maxLength={20_000}
          placeholder={session === undefined ? "Ask for something on a device" : "Ask for the next thing"}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="agent-side-actions">
          {active && (
            <button
              type="button"
              className="btn sm"
              aria-pressed={paused}
              data-usage={paused ? "resume-all" : "pause-all"}
              title={`Pauses every agent, macro and script${pauseKeys === "" ? "" : ` (${pauseKeys})`}`}
              onClick={() => void togglePause()}
            >
              <Icon name={paused ? "play" : "pause"} size="sm" />
              {paused ? "Resume" : "Pause"}
            </button>
          )}
          {active ? (
            <button type="button" className="btn sm agentchat-stop agent-side-send" onClick={() => void stop()}>
              <span className="agentchat-stop-square" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button type="submit" className="btn sm primary agent-side-send" disabled={draft.trim() === "" || busy}>
              Send
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
