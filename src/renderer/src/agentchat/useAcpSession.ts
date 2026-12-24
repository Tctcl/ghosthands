import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpAgentId, AcpPermissionRequest, AcpSessionSnapshot } from "../../../shared/acp.js";
import { applyAcpEvent, INITIAL_ACP_CHAT_STATE, type AcpChatState, type AcpChatTurn } from "./state";
import { isActiveStatus } from "./task";

/** An agent that hasn't stopped its request by then is ended. */
const CANCEL_GRACE_MS = 3_000;

export interface AcpSessionView {
  /** Earlier requests of this conversation, oldest first. */
  readonly history: readonly AcpChatTurn[];
  readonly session: AcpSessionSnapshot | undefined;
  readonly message: string;
  readonly thought: string;
  readonly permissions: readonly AcpPermissionRequest[];
  readonly paused: boolean;
  readonly error: string | undefined;
  /** Starts (or reuses) an agent session and sends one request. Resolves when the turn ends. */
  readonly run: (agentId: AcpAgentId, text: string) => Promise<void>;
  /** Stops the current request. The agent keeps the conversation unless it doesn't react. */
  readonly stop: () => Promise<void>;
  /** Ends the agent and empties the conversation. */
  readonly reset: () => Promise<void>;
  readonly togglePause: () => Promise<void>;
  readonly respondPermission: (requestId: string, optionId?: string) => void;
}

/** Keeps the window in sync with the main-process ACP session and global pause. */
export function useAcpSession(): AcpSessionView {
  const [state, setState] = useState<AcpChatState>(INITIAL_ACP_CHAT_STATE);
  const stateRef = useRef(state);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = window.ghosthands.acp.onUpdate((event) => {
      if (mounted.current) setState((current) => applyAcpEvent(current, event));
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void window.ghosthands.agentsState().then(
      (agentsState) => {
        if (active) setPaused(agentsState.paused);
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (active && event.kind === "state") setPaused(event.state.paused);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const run = useCallback(async (agentId: AcpAgentId, text: string) => {
    const trimmed = text.trim();
    if (trimmed === "") {
      setError("Write a request for the agent.");
      return;
    }
    const current = stateRef.current.session;
    if (current !== undefined && isActiveStatus(current.status)) {
      setError(`${current.agentName} is still working. Stop it or wait for it to finish.`);
      return;
    }
    setError(undefined);
    let sessionId: string;
    if (
      current !== undefined &&
      current.agentId === agentId &&
      (current.status === "ready" || current.status === "done" || current.status === "cancelled")
    ) {
      sessionId = current.sessionId;
    } else {
      if (current !== undefined) {
        try {
          await window.ghosthands.acp.stop(current.sessionId);
        } catch {
          // The main process cleans up a session that is already gone.
        }
      }
      let started;
      try {
        started = await window.ghosthands.acp.start({ agentId });
      } catch {
        if (mounted.current) setError("Could not start the agent. Try again.");
        return;
      }
      if (!started.ok) {
        if (mounted.current) setError(started.error);
        return;
      }
      sessionId = started.session.sessionId;
    }
    try {
      const result = await window.ghosthands.acp.prompt({ sessionId, text: trimmed });
      if (!result.ok && mounted.current && result.error !== "The agent was stopped.") setError(result.error);
    } catch {
      if (mounted.current) setError("The agent did not answer. Check that it still runs, then try again.");
    }
  }, []);

  const end = useCallback(async (sessionId: string) => {
    try {
      await window.ghosthands.acp.stop(sessionId);
    } catch {
      if (mounted.current) setError("Could not stop the agent. Try again.");
    }
  }, []);

  const stop = useCallback(async () => {
    const current = stateRef.current.session;
    if (current === undefined) return;
    // Starting can't be cancelled, and a second press means the first one didn't help.
    if (current.status !== "running") return end(current.sessionId);
    try {
      await window.ghosthands.acp.cancel(current.sessionId);
    } catch {
      return end(current.sessionId);
    }
    setTimeout(() => {
      const later = stateRef.current.session;
      if (later?.sessionId === current.sessionId && later.turn === current.turn && isActiveStatus(later.status)) {
        void end(current.sessionId);
      }
    }, CANCEL_GRACE_MS);
  }, [end]);

  const reset = useCallback(async () => {
    const current = stateRef.current.session;
    if (current !== undefined) await end(current.sessionId);
    if (!mounted.current) return;
    setError(undefined);
    setState(INITIAL_ACP_CHAT_STATE);
  }, [end]);

  const togglePause = useCallback(async () => {
    try {
      await window.ghosthands.setPaused(!paused);
    } catch {
      if (mounted.current) setError("Could not change pause. Try again.");
    }
  }, [paused]);

  const respondPermission = useCallback((requestId: string, optionId?: string) => {
    setState((current) => applyAcpEvent(current, { kind: "permission-done", requestId }));
    void window.ghosthands.acp
      .respondPermission({ requestId, ...(optionId === undefined ? {} : { optionId }) })
      .catch(() => undefined);
  }, []);

  return {
    history: state.history,
    session: state.session,
    message: state.message,
    thought: state.thought,
    permissions: state.permissions,
    paused,
    error,
    run,
    stop,
    reset,
    togglePause,
    respondPermission,
  };
}
