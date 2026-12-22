import type { AcpEvent, AcpPermissionRequest, AcpSessionSnapshot } from "../../../shared/acp.js";

export interface AcpChatState {
  readonly session: AcpSessionSnapshot | undefined;
  readonly message: string;
  readonly thought: string;
  readonly permissions: readonly AcpPermissionRequest[];
}

export const INITIAL_ACP_CHAT_STATE: AcpChatState = {
  session: undefined,
  message: "",
  thought: "",
  permissions: [],
};

/** Applies one main-process ACP event to the window's session view. */
export function applyAcpEvent(state: AcpChatState, event: AcpEvent): AcpChatState {
  switch (event.kind) {
    case "session": {
      const session = event.session;
      const previous = state.session;
      const newSession = previous === undefined || previous.sessionId !== session.sessionId;
      const newTurn = previous === undefined || previous.turn !== session.turn;
      const ended = session.status === "stopped" || session.status === "error";
      return {
        session,
        message: newSession || newTurn ? "" : state.message,
        thought: newSession || newTurn ? "" : state.thought,
        permissions: ended
          ? state.permissions.filter((request) => request.sessionId !== session.sessionId)
          : state.permissions,
      };
    }
    case "message":
      if (state.session?.sessionId !== event.sessionId || state.session.turn !== event.turn) return state;
      return { ...state, message: state.message + event.text };
    case "thought":
      if (state.session?.sessionId !== event.sessionId || state.session.turn !== event.turn) return state;
      return { ...state, thought: state.thought + event.text };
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
