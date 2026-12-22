import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpAgentInfo } from "../../../shared/acp.js";

export interface DetectedAgents {
  readonly agents: readonly AcpAgentInfo[];
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly refresh: () => void;
}

/** Lists the known ACP agents on PATH and whether each is installed. */
export function useDetectedAgents(): DetectedAgents {
  const [agents, setAgents] = useState<readonly AcpAgentInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const mounted = useRef(true);
  const requestId = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchAgents = useCallback(() => {
    requestId.current += 1;
    const current = requestId.current;
    return window.ghosthands.acp.detect().then(
      (list) => {
        if (!mounted.current || current !== requestId.current) return;
        setAgents(list);
        setError(undefined);
        setLoading(false);
      },
      () => {
        if (!mounted.current || current !== requestId.current) return;
        setError("Could not check which agents are installed. Try again.");
        setLoading(false);
      },
    );
  }, []);

  const refresh = useCallback(() => {
    setLoading(true);
    setError(undefined);
    void fetchAgents();
  }, [fetchAgents]);

  useEffect(() => {
    void fetchAgents();
  }, [fetchAgents]);

  return { agents, loading, error, refresh };
}
