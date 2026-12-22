import { useState } from "react";
import type { ActivityEntry, AgentsState, PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import {
  ConnectedAgentsSection,
  McpServerSection,
  NamedTokensSection,
  PermissionPromptsSection,
  SavedPermissionsSection,
  SharedTokenSection,
} from "./AgentSections";

export function AgentsPanel({
  state,
  prompts = [],
  activity = [],
  now,
  onAnswer,
  onConfigureAgents = () => undefined,
}: {
  state: AgentsState | undefined;
  prompts?: readonly PermissionPrompt[];
  activity?: readonly ActivityEntry[];
  now: number;
  onAnswer?: (id: string, answer: PermissionAnswer) => void;
  onConfigureAgents?: () => void;
}) {
  const [tab, setTab] = useState<"agents" | "tokens">("agents");
  const namedTokens = state?.namedTokens ?? [];
  const permissions = state?.permissions ?? [];

  return (
    <div className="panel-stack agents-panel">
      <header className="panel-head">
        <h2>Agents</h2>
        <p>Connected agents, permissions and tokens.</p>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Agents sections">
        <button type="button" role="tab" aria-selected={tab === "agents"} onClick={() => setTab("agents")}>
          Agents
        </button>
        <button type="button" role="tab" aria-selected={tab === "tokens"} onClick={() => setTab("tokens")}>
          Tokens
        </button>
      </div>

      {tab === "agents" ? (
        <div className="panel-content" role="tabpanel" aria-label="Agents and permissions">
          <ConnectedAgentsSection state={state} activity={activity} now={now} />
          <PermissionPromptsSection prompts={prompts} {...(onAnswer === undefined ? {} : { onAnswer })} />
          <details className="panel-disclosure" open={permissions.length > 0}>
            <summary>Saved permissions ({permissions.length})</summary>
            {permissions.length === 0 ? (
              <p className="small muted">No saved permissions. Use Always allow on a prompt to remember one.</p>
            ) : (
              <SavedPermissionsSection permissions={permissions} />
            )}
          </details>
          <div className="panel-foot">
            <p className="hint">Permission prompts appear in every mode. Agents only see devices whose screen is open.</p>
            <button type="button" className="btn sm" onClick={onConfigureAgents}>
              Configure agents
            </button>
          </div>
        </div>
      ) : (
        <div className="panel-content" role="tabpanel" aria-label="Tokens and endpoint">
          {state === undefined ? (
            <p className="small muted">Reading the MCP server state.</p>
          ) : (
            <>
              <McpServerSection state={state} />
              <SharedTokenSection state={state} />
              <NamedTokensSection tokens={namedTokens} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
