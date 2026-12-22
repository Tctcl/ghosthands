import { useState } from "react";
import { displayName, type Device } from "../../../shared/devices.js";
import type { Macro, MacroStep } from "../../../shared/macros.js";
import { describeSchedule, type ScheduleInput } from "../../../shared/schedules.js";
import type { MacrosView } from "../useMacros";
import { useSchedules } from "../useSchedules";
import { StepEditor } from "../workspace/StepEditor";

function madeBy(createdBy: string): string {
  return createdBy === "user" ? "made by you" : `made by ${createdBy}`;
}

/** The macros panel in Use mode: record, run, rename, edit steps, import/export and delete, plus schedules. */
export function MacrosPanel({
  serial,
  display,
  devices,
  macros,
  recording,
  draftSteps,
  onStartRecording,
  onStopRecording,
  onDraftStepsChange,
  onDiscardDraft,
  compact = false,
}: {
  serial: string | undefined;
  display?: string | undefined;
  devices: readonly Device[];
  macros: MacrosView;
  recording: boolean;
  draftSteps: readonly MacroStep[];
  onStartRecording: () => void;
  onStopRecording: () => void;
  onDraftStepsChange: (steps: readonly MacroStep[]) => void;
  onDiscardDraft: () => void;
  /** Fits the right mode panel: hides schedules and limits the list until Show all. */
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const shownMacros = compact && !showAll ? macros.macros.slice(0, 2) : macros.macros;
  const [draftName, setDraftName] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [runningId, setRunningId] = useState<string>();
  const [runStatus, setRunStatus] = useState<{ readonly ok: boolean; readonly message: string }>();
  const [renamingId, setRenamingId] = useState<string>();
  const [renameValue, setRenameValue] = useState("");
  const [editingId, setEditingId] = useState<string>();
  const [editSteps, setEditSteps] = useState<readonly MacroStep[]>([]);
  const [deletingId, setDeletingId] = useState<string>();
  const [fileStatus, setFileStatus] = useState<{ readonly ok: boolean; readonly message: string }>();
  const schedules = useSchedules();
  const [scheduleMacroId, setScheduleMacroId] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"daily" | "interval">("daily");
  const [scheduleTime, setScheduleTime] = useState("09:00");
  const [scheduleEvery, setScheduleEvery] = useState("30");
  const [scheduleSerials, setScheduleSerials] = useState<string[]>([]);
  const [scheduleStatus, setScheduleStatus] = useState<{ readonly ok: boolean; readonly message: string }>();
  const selectedScheduleMacroId =
    scheduleMacroId !== "" && macros.macros.some((macro) => macro.id === scheduleMacroId)
      ? scheduleMacroId
      : (macros.macros[0]?.id ?? "");
  const importMacro = async (): Promise<void> => {
    setFileStatus(undefined);
    const outcome = await macros.importNew();
    if (outcome.message !== "") setFileStatus(outcome);
  };
  const exportMacro = async (macro: Macro): Promise<void> => {
    setFileStatus(undefined);
    const outcome = await macros.exportOne(macro.id);
    if (outcome.message !== "") setFileStatus(outcome);
  };
  const toggleScheduleSerial = (deviceSerial: string): void => {
    setScheduleSerials((list) =>
      list.includes(deviceSerial) ? list.filter((item) => item !== deviceSerial) : [...list, deviceSerial],
    );
  };
  const createSchedule = async (): Promise<void> => {
    if (selectedScheduleMacroId === "" || scheduleSerials.length === 0) return;
    const everyMinutes = Number(scheduleEvery);
    if (scheduleMode === "interval" && (!Number.isInteger(everyMinutes) || everyMinutes < 1 || everyMinutes > 1440)) {
      setScheduleStatus({ ok: false, message: "Enter minutes between 1 and 1440." });
      return;
    }
    const input: ScheduleInput =
      scheduleMode === "daily"
        ? { macroId: selectedScheduleMacroId, mode: "daily", time: scheduleTime, serials: scheduleSerials }
        : { macroId: selectedScheduleMacroId, mode: "interval", everyMinutes, serials: scheduleSerials };
    const ok = await schedules.create(input);
    if (ok) {
      setScheduleStatus({ ok: true, message: "Schedule saved." });
      setScheduleSerials([]);
    } else {
      setScheduleStatus(undefined);
    }
  };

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
        <div className="macro-actions">
          <button type="button" className="link-button" onClick={macros.refresh}>
            Refresh
          </button>
          <button type="button" className="link-button" onClick={() => void importMacro()}>
            Import
          </button>
        </div>
      </div>

      {fileStatus !== undefined && (
        <p className={fileStatus.ok ? "small muted macro-status" : "small error-text macro-status"} role="status">
          {fileStatus.message}
        </p>
      )}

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
          {shownMacros.map((macro) => (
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
                  <button type="button" className="button compact" onClick={() => void exportMacro(macro)}>
                    Export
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
      {compact && !showAll && macros.macros.length > shownMacros.length && (
        <button type="button" className="btn xs" onClick={() => setShowAll(true)}>
          Show all {macros.macros.length} macros
        </button>
      )}

      {!compact && (
      <section className="schedules-section" aria-label="Schedules">
        <div className="section-head">
          <span className="label">Schedules</span>
          <span className="small muted">{schedules.schedules.length}</span>
        </div>

        {schedules.error !== undefined && (
          <p className="small error-text" role="alert">
            {schedules.error}
          </p>
        )}

        {macros.macros.length === 0 ? (
          <p className="small muted macro-empty">Save a macro first, then schedule it.</p>
        ) : (
          <div className="schedule-form">
            <label className="small macro-field">
              Macro
              <select
                className="macro-input"
                value={selectedScheduleMacroId}
                onChange={(event) => setScheduleMacroId(event.target.value)}
              >
                {macros.macros.map((macro) => (
                  <option key={macro.id} value={macro.id}>
                    {macro.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="schedule-row">
              <label className="small macro-field">
                Runs
                <select
                  className="macro-input"
                  value={scheduleMode}
                  onChange={(event) => setScheduleMode(event.target.value === "interval" ? "interval" : "daily")}
                >
                  <option value="daily">Daily at a time</option>
                  <option value="interval">Every N minutes</option>
                </select>
              </label>
              {scheduleMode === "daily" ? (
                <label className="small macro-field">
                  Time
                  <input
                    className="macro-input"
                    type="time"
                    value={scheduleTime}
                    onChange={(event) => setScheduleTime(event.target.value)}
                  />
                </label>
              ) : (
                <label className="small macro-field">
                  Every minutes
                  <input
                    className="macro-input macro-number"
                    type="number"
                    min={1}
                    max={1440}
                    value={scheduleEvery}
                    onChange={(event) => setScheduleEvery(event.target.value)}
                  />
                </label>
              )}
            </div>
            <fieldset className="schedule-devices">
              <legend className="small muted">Devices</legend>
              {devices.length === 0 ? (
                <span className="small muted">No devices are connected.</span>
              ) : (
                devices.map((device) => (
                  <label key={device.serial} className="small macro-option">
                    <input
                      type="checkbox"
                      checked={scheduleSerials.includes(device.serial)}
                      onChange={() => toggleScheduleSerial(device.serial)}
                    />
                    {displayName(device)}
                  </label>
                ))
              )}
            </fieldset>
            <div className="macro-actions">
              <button
                type="button"
                className="button compact primary"
                disabled={
                  selectedScheduleMacroId === "" || scheduleSerials.length === 0 || scheduleTime.trim() === ""
                }
                onClick={() => void createSchedule()}
              >
                Add schedule
              </button>
            </div>
            {scheduleStatus !== undefined && (
              <p
                className={scheduleStatus.ok ? "small muted macro-status" : "small error-text macro-status"}
                role="status"
              >
                {scheduleStatus.message}
              </p>
            )}
          </div>
        )}

        {schedules.schedules.length > 0 && (
          <ul className="macro-list">
            {schedules.schedules.map((schedule) => {
              const macro = macros.macros.find((item) => item.id === schedule.macroId);
              return (
                <li key={schedule.id} className="macro-item">
                  <div className="macro-item-head">
                    <span className="macro-name">{macro?.name ?? `Missing macro ${schedule.macroId}`}</span>
                    <span className="small muted">{schedule.enabled ? "On" : "Off"}</span>
                  </div>
                  <span className="small muted">{describeSchedule(schedule)}</span>
                  <span className="small muted">{schedule.serials.join(", ")}</span>
                  <div className="macro-actions">
                    <button
                      type="button"
                      className="button compact"
                      onClick={() =>
                        void schedules.setEnabled({ id: schedule.id, enabled: !schedule.enabled })
                      }
                    >
                      {schedule.enabled ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      className="link-button danger"
                      onClick={() => void schedules.remove(schedule.id)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}
    </aside>
  );
}
