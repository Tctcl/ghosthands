import type { AcpEvent, AcpPermissionRequest, AcpSessionSnapshot, AcpSessionStatus } from "../../../shared/acp.js";

/** One earlier request in the sidebar's conversation. */
export interface AcpChatTurn {
  readonly key: string;
  readonly agentName: string;
  readonly request: string;
  readonly message: string;
  readonly status: AcpSessionStatus;
  readonly error?: string;
  /** True when the agent was started again after this, so it no longer remembers it. */
  readonly forgotten: boolean;
}

const MAX_HISTORY = 50;

export interface AcpChatState {
  readonly history: readonly AcpChatTurn[];
  readonly session: AcpSessionSnapshot | undefined;
  readonly message: string;
  readonly thought: string;
  /** True when something happened since the last thought chunk, so the next one starts on a new line. */
  readonly thoughtBreak: boolean;
  readonly permissions: readonly AcpPermissionRequest[];
}

export const INITIAL_ACP_CHAT_STATE: AcpChatState = {
  history: [],
  session: undefined,
  message: "",
  thought: "",
  thoughtBreak: false,
  permissions: [],
};

function appendThought(current: string, breakBefore: boolean, text: string): string {
  if (current === "" || !breakBefore) return current + text;
  if (current.endsWith("\n") || text.startsWith("\n")) return current + text;
  return `${current}\n${text}`;
}

function pastTurn(state: AcpChatState): AcpChatTurn | undefined {
  const { session } = state;
  if (session === undefined || session.request.trim() === "") return undefined;
  return {
    key: `${session.sessionId}:${session.turn}`,
    agentName: session.agentName,
    request: session.request,
    message: state.message,
    // Only a finished turn is followed by another one.
    status: session.status === "running" || session.status === "cancelling" ? "cancelled" : session.status,
    ...(session.error === undefined ? {} : { error: session.error }),
    forgotten: false,
  };
}

/** Applies one main-process ACP event to the window's session view. */
export function applyAcpEvent(state: AcpChatState, event: AcpEvent): AcpChatState {
  switch (event.kind) {
    case "session": {
      const session = event.session;
      const previous = state.session;
      const newSession = previous === undefined || previous.sessionId !== session.sessionId;
      const newTurn = previous === undefined || previous.turn !== session.turn;
      const ended = session.status === "stopped" || session.status === "error";
      const past = newSession || newTurn ? pastTurn(state) : undefined;
      const kept = past === undefined ? state.history : [...state.history, past].slice(-MAX_HISTORY);
      return {
        history:
          newSession && previous !== undefined ? kept.map((turn) => (turn.forgotten ? turn : { ...turn, forgotten: true })) : kept,
        session,
        message: newSession || newTurn ? "" : state.message,
        thought: newSession || newTurn ? "" : state.thought,
        thoughtBreak: newSession || newTurn ? false : state.thought !== "",
        permissions: ended
          ? state.permissions.filter((request) => request.sessionId !== session.sessionId)
          : state.permissions,
      };
    }
    case "message":
      if (state.session?.sessionId !== event.sessionId || state.session.turn !== event.turn) return state;
      return {
        ...state,
        message: state.message + event.text,
        thoughtBreak: state.thought !== "" ? true : state.thoughtBreak,
      };
    case "thought":
      if (state.session?.sessionId !== event.sessionId || state.session.turn !== event.turn) return state;
      return {
        ...state,
        thought: appendThought(state.thought, state.thoughtBreak, event.text),
        thoughtBreak: false,
      };
    case "permission":
      if (state.permissions.some((request) => request.requestId === event.request.requestId)) return state;
      return { ...state, permissions: [...state.permissions, event.request] };
    case "permission-done":
      return {
        ...state,
        permissions: state.permissions.filter((request) => request.requestId !== event.requestId),
      };
  }
}
