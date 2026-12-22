import { useCallback, useEffect, useState } from "react";
import type { AcpPermissionRequest } from "../../../shared/acp.js";

export interface AcpPermissionsView {
  readonly permissions: readonly AcpPermissionRequest[];
  /** Answers one prompt. Omit optionId to cancel it. */
  readonly respondPermission: (requestId: string, optionId?: string) => void;
}

/**
 * Pending permission requests for AgentPermissionPrompt cards. Mount where the
 * command bar places prompts, for example beside the Ask an agent panel.
 */
export function useAcpPermissions(): AcpPermissionsView {
  const [permissions, setPermissions] = useState<readonly AcpPermissionRequest[]>([]);

  useEffect(() => {
    const unsubscribe = window.ghosthands.acp.onUpdate((event) => {
      if (event.kind === "permission") {
        const request = event.request;
        setPermissions((list) =>
          list.some((item) => item.requestId === request.requestId) ? list : [...list, request],
        );
      } else if (event.kind === "permission-done") {
        setPermissions((list) => list.filter((item) => item.requestId !== event.requestId));
      }
    });
    return unsubscribe;
  }, []);

  const respondPermission = useCallback((requestId: string, optionId?: string) => {
    setPermissions((list) => list.filter((item) => item.requestId !== requestId));
    void window.ghosthands.acp
      .respondPermission({ requestId, ...(optionId === undefined ? {} : { optionId }) })
      .catch(() => undefined);
  }, []);

  return { permissions, respondPermission };
}
