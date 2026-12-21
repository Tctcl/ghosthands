import { useState } from "react";
import type { Macro, MacroStep } from "../../shared/macros.js";
import type { MacrosView } from "./useMacros";
import { StepEditor } from "./StepEditor";

function madeBy(createdBy: string): string {
  return createdBy === "user" ? "made by you" : `made by ${createdBy}`;
}

/** The macros panel in Use mode: record, run, rename, edit steps and delete. */
export function MacrosPanel({
  serial,
  display,
  macros,
  recording,
  draftSteps,
  onStartRecording,
  onStopRecording,
  onDraftStepsChange,
  onDiscardDraft,
}: {
  serial: string | undefined;
  display?: string | undefined;
  macros: MacrosView;
  recording: boolean;
  draftSteps: readonly MacroStep[];
  onStartRecording: () => void;
  onStopRecording: () => void;
  onDraftStepsChange: (steps: readonly MacroStep[]) => void;
  onDiscardDraft: () => void;
}) {
  const [draftName, setDraftName] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [runningId, setRunningId] = useState<string>();
  const [runStatus, setRunStatus] = useState<{ readonly ok: boolean; readonly message: string }>();
  const [renamingId, setRenamingId] = useState<string>();
  const [renameValue, setRenameValue] = useState("");
  const [editingId, setEditingId] = useState<string>();
  const [editSteps, setEditSteps] = useState<readonly MacroStep[]>([]);
  const [deletingId, setDeletingId] = useState<string>();

  const saveDraft = async (): Promise<void> => {
    const name = draftName.trim();
    if (name === "" || draftSteps.length === 0) return;
    setSavingDraft(true);
    const saved = await macros.saveNew(name, draftSteps);
    setSavingDraft(false);
    if (saved) {
      setDraftName("");
      onDiscardDraft();
    }
  };

  const runMacro = async (macro: Macro): Promise<void> => {
    if (serial === undefined) return;
    setRunningId(macro.id);
    setRunStatus(undefined);
    const message = await macros.run(serial, macro.id, display);
    setRunningId(undefined);
    setRunStatus(message);
  };

  const startRename = (macro: Macro): void => {
    setRenamingId(macro.id);
    setRenameValue(macro.name);
    setDeletingId(undefined);
  };

  const saveRename = async (macro: Macro): Promise<void> => {
    const name = renameValue.trim();
    if (name === "") return;
    if (await macros.update({ id: macro.id, name })) setRenamingId(undefined);
  };

  const startEdit = (macro: Macro): void => {
    setEditingId(macro.id);
    setEditSteps(macro.steps);
    setDeletingId(undefined);
  };

  const saveEdit = async (macro: Macro): Promise<void> => {
    if (editSteps.length === 0) return;
    if (await macros.update({ id: macro.id, steps: editSteps })) setEditingId(undefined);
  };

  const confirmDelete = async (macro: Macro): Promise<void> => {
    if (await macros.remove(macro.id)) {
      setDeletingId(undefined);
      if (editingId === macro.id) setEditingId(undefined);
      if (renamingId === macro.id) setRenamingId(undefined);
    }
  };

  const hasDraft = recording || draftSteps.length > 0;

  return (
    <aside className="macros-panel" aria-label="Macros">
      <header className="macros-head">
        <h2 className="tile-title">Macros</h2>
        <span className="small muted">{macros.macros.length}</span>
      </header>

      <div className="macro-record-row">
        {recording ? (
          <button type="button" className="button compact" onClick={onStopRecording}>
            Stop recording
          </button>
        ) : (
          <button type="button" className="button compact primary" disabled={serial === undefined} onClick={onStartRecording}>
            Record
          </button>
        )}
        <button type="button" className="link-button" onClick={macros.refresh}>
          Refresh
        </button>
      </div>

      {recording && (
        <p className="small macro-recording" role="status">
          <span className="dot live" />
          Recording taps, swipes and typing on the screen
        </p>
      )}

      {macros.error !== undefined && (
        <p className="small error-text" role="alert">
          {macros.error}
        </p>
      )}

      {hasDraft && (
        <section className="macro-draft" aria-label="Recorded steps">
          <div className="section-head">
            <span className="label">Recorded steps</span>
            <span className="small muted">{draftSteps.length}</span>
          </div>
          <StepEditor steps={draftSteps} onChange={onDraftStepsChange} />
          <div className="macro-save-row">
            <label className="small macro-field">
              Macro name
              <input
                className="macro-input"
                type="text"
                value={draftName}
                maxLength={100}
                placeholder="Order coffee"
                onChange={(event) => setDraftName(event.target.value)}
              />
            </label>
            <div className="macro-actions">
              <button
                type="button"
                className="button compact primary"
                disabled={savingDraft || draftName.trim() === "" || draftSteps.length === 0}
                onClick={() => void saveDraft()}
              >
                Save macro
              </button>
              <button
                type="button"
                className="button compact"
                disabled={savingDraft}
                onClick={() => {
                  setDraftName("");
                  onDiscardDraft();
                }}
              >
                Discard
              </button>
            </div>
          </div>
        </section>
      )}

      {runStatus !== undefined && (
        <p className={runStatus.ok ? "small muted macro-status" : "small error-text macro-status"} role="status">
          {runStatus.message}
        </p>
      )}

      {macros.macros.length === 0 ? (
        <p className="small muted macro-empty">
          No macros saved yet. Pick a device, press Record and use the screen to capture a sequence.
        </p>
      ) : (
        <ul className="macro-list">
          {macros.macros.map((macro) => (
            <li key={macro.id} className="macro-item">
              <div className="macro-item-head">
                <span className="macro-name">{macro.name}</span>
                <span className="small muted">{macro.steps.length} steps</span>
              </div>
              <span className="small muted">{madeBy(macro.createdBy)}</span>

              {renamingId === macro.id ? (
                <div className="macro-inline-form">
                  <input
                    className="macro-input"
                    type="text"
                    value={renameValue}
                    maxLength={100}
                    aria-label={`New name for ${macro.name}`}
                    onChange={(event) => setRenameValue(event.target.value)}
                  />
                  <div className="macro-actions">
                    <button
                      type="button"
                      className="button compact primary"
                      disabled={renameValue.trim() === ""}
                      onClick={() => void saveRename(macro)}
                    >
                      Save name
                    </button>
                    <button type="button" className="button compact" onClick={() => setRenamingId(undefined)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="macro-actions">
                  <button
                    type="button"
                    className="button compact"
                    disabled={serial === undefined || runningId !== undefined}
                    onClick={() => void runMacro(macro)}
                  >
                    {runningId === macro.id ? "Running" : "Run"}
                  </button>
                  <button type="button" className="button compact" onClick={() => startRename(macro)}>
                    Rename
                  </button>
                  <button type="button" className="button compact" onClick={() => startEdit(macro)}>
                    Edit steps
                  </button>
                  <button type="button" className="link-button danger" onClick={() => setDeletingId(macro.id)}>
                    Delete
                  </button>
                </div>
              )}

              {deletingId === macro.id && (
                <div className="macro-inline-form">
                  <p className="small muted">Delete this macro? This cannot be undone.</p>
                  <div className="macro-actions">
                    <button type="button" className="button compact" onClick={() => setDeletingId(undefined)}>
                      Cancel
                    </button>
                    <button type="button" className="button compact" onClick={() => void confirmDelete(macro)}>
                      Delete macro
                    </button>
                  </div>
                </div>
              )}

              {editingId === macro.id && (
                <div className="macro-inline-form">
                  <StepEditor steps={editSteps} onChange={setEditSteps} />
                  <div className="macro-actions">
                    <button
                      type="button"
                      className="button compact primary"
                      disabled={editSteps.length === 0}
                      onClick={() => void saveEdit(macro)}
                    >
                      Save steps
                    </button>
                    <button type="button" className="button compact" onClick={() => setEditingId(undefined)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
