import { useState } from "react";
import { AGENT_LEVELS, LEVEL_LABELS, policyFor, RISKY_KINDS, type AgentLevel, type AgentLevelsState, type AgentPolicy, type RiskyKind } from "../../../shared/levels.js";

const MEANING: Readonly<Record<AgentLevel, string>> = {
  ask: "Asks once per device or website and use, and before each step ticked below.",
  yolo_light: "Asks only before each step ticked below. When you don't answer, it skips that step and goes on.",
  yolo: "Never asks. Only pairing or connecting a new device and reading or changing tokens still need you.",
};

const STEPS: Readonly<Record<RiskyKind, string>> = {
  buy: "Paying",
  delete_account: "Deleting an account",
  erase: "Wiping or flashing a device",
  delete_many: "Deleting many things at once",
  security: "Changing passwords or security settings",
  post: "Posting publicly",
  message: "Messaging people",
};

/** How much the agents of one token may do without a question. null is the shared token. */
export function LevelControl({ name, levels }: { name: string | null; levels: AgentLevelsState | undefined }) {
  const policy = policyFor(levels, name);
  const [explaining, setExplaining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (next: AgentPolicy): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await window.ghosthands.setAgentPolicy(name, next);
      setExplaining(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const choose = (level: AgentLevel): void => {
    if (level === "yolo" && policy.level !== "yolo" && levels?.yoloExplained !== true) setExplaining(true);
    else void save({ ...policy, level });
  };
  const toggle = (kind: RiskyKind): void => {
    const unasked = policy.unasked.includes(kind) ? policy.unasked.filter((other) => other !== kind) : [...policy.unasked, kind];
    void save({ ...policy, unasked });
  };

  return (
    <div className="agent-field ac-level">
      <span className="label">Questions</span>
      <div className="segmented" role="group" aria-label={`Questions from ${name ?? "agents with the shared token"}`}>
        {AGENT_LEVELS.map((level) => (
          <button key={level} type="button" aria-pressed={policy.level === level} disabled={busy} onClick={() => choose(level)}>
            {LEVEL_LABELS[level]}
          </button>
        ))}
      </div>
      <p className="small muted">{MEANING[policy.level]}</p>
      {explaining && (
        <div className="confirm-row">
          <p className="small">
            In YOLO nothing asks you first. A website or message can hold instructions for the agent, and nothing stops
            it from following them. It could pay, delete or post. Use a separate account, PC or virtual device for it.
            You still see everything, it is all in the log, and Pause always works.
          </p>
          <div className="confirm-actions">
            <button type="button" className="btn xs" disabled={busy} onClick={() => setExplaining(false)}>
              Cancel
            </button>
            <button type="button" className="btn xs" disabled={busy} onClick={() => void save({ ...policy, level: "yolo" })}>
              Turn on YOLO
            </button>
          </div>
        </div>
      )}
      {policy.level !== "yolo" && (
        <details className="ac-details">
          <summary className="ac-summary">
            Asks before {RISKY_KINDS.length - policy.unasked.length} of {RISKY_KINDS.length} risky steps
          </summary>
          <div className="ac-details-body">
            <p className="small muted">Ghosthands goes by the words on a button, so it can miss one.</p>
            {RISKY_KINDS.map((kind) => (
              <label key={kind} className="ac-choice">
                <input type="checkbox" checked={!policy.unasked.includes(kind)} disabled={busy} onChange={() => toggle(kind)} />
                {STEPS[kind]}
              </label>
            ))}
          </div>
        </details>
      )}
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
