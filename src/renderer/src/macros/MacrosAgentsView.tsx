import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEntry } from "../../../shared/agents.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import {
  appendRecordedStep,
  type Macro,
  type MacroStep,
  type NormalizedPoint,
} from "../../../shared/macros.js";
import { describeSchedule, type ScheduleInput } from "../../../shared/schedules.js";
import { Icon } from "../Icons";
import { ScreenView } from "../ScreenView";
import { StepEditor } from "../workspace/StepEditor";
import { useAgents } from "../useAgents";
import { useDevices } from "../useDevices";
import { useMacros } from "../useMacros";
import { useSchedules } from "../useSchedules";
import {
  agentTaskStatus,
  describeLastRun,
  lastMacroRun,
  macroDeviceInfo,
  macroScheduleText,
  runSerialForMacro,
} from "./model";
import "./macros.css";

function noopOpenScreen(): void {
  // This page only reads agents; the canvas handles opening screens.
}
function noopCloseScreen(): void {
  // This page only reads agents; the canvas handles opening screens.
}
function noopAction(): void {
  // This page only reads agents; the canvas handles opening screens.
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function runText(
  macro: Macro,
  activity: readonly ActivityEntry[],
  local: { readonly ok: boolean; readonly time: string } | undefined,
  now: number,
): string {
  const fromActivity = lastMacroRun(macro, activity);
  const activityTime = fromActivity === undefined ? -Infinity : Date.parse(fromActivity.time);
  const localTime = local === undefined ? -Infinity : Date.parse(local.time);
  if (local !== undefined && localTime >= activityTime) {
    return `Last run: ${describeLastRun({ time: local.time, ok: local.ok }, now)}`;
  }
  if (fromActivity !== undefined) return `Last run: ${describeLastRun(fromActivity, now)}`;
  return "Last run: not yet";
}

export function MacrosAgentsView({ onBack }: { readonly onBack: () => void }) {
  const macros = useMacros();
  const schedules = useSchedules();
  const devicesResult = useDevices();
  const devices: readonly Device[] = devicesResult?.ok === true ? devicesResult.devices : [];
  const readyDevices = devices.filter(isReady);
  const agents = useAgents(noopOpenScreen, noopCloseScreen, noopAction);
  const now = useNow();

  const [selectedId, setSelectedId] = useState<string>();
  const selectedMacro = macros.macros.find((macro) => macro.id === selectedId) ?? macros.macros[0];
  const [stepEdits, setStepEdits] = useState<Readonly<Record<string, readonly MacroStep[]>>>({});
  const [status, setStatus] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [runningId, setRunningId] = useState<string>();
  const [localRuns, setLocalRuns] = useState<
    Readonly<Record<string, { readonly ok: boolean; readonly time: string }>>
  >({});
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<"daily" | "interval">("daily");
  const [scheduleTime, setScheduleTime] = useState("07:30");
  const [scheduleEvery, setScheduleEvery] = useState("60");
  const [scheduleSerials, setScheduleSerials] = useState<readonly string[]>([]);
  const [scheduleStatus, setScheduleStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const [recorderOpen, setRecorderOpen] = useState(false);
  const [recorderSerial, setRecorderSerial] = useState("");
  const [recording, setRecording] = useState(false);
  const [draftSteps, setDraftSteps] = useState<readonly MacroStep[]>([]);
  const [draftName, setDraftName] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [recorderMessage, setRecorderMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const recordQueue = useRef<Promise<void>>(Promise.resolve());
  const recordSession = useRef(0);

  const selectMacro = (id: string): void => {
    setSelectedId(id);
    setRenaming(false);
    setDeleting(false);
  };

  const editSteps =
    selectedMacro === undefined
      ? []
      : (stepEdits[selectedMacro.id] ?? selectedMacro.steps);

  const setEditSteps = (steps: readonly MacroStep[]): void => {
    if (selectedMacro === undefined) return;
    const id = selectedMacro.id;
    setStepEdits((current) => ({ ...current, [id]: steps }));
  };

  const clearStepEdits = (id: string): void => {
    setStepEdits((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const closeRecorder = useCallback(() => {
    recordSession.current += 1;
    setRecorderOpen(false);
    setRecording(false);
    setDraftSteps([]);
    setDraftName("");
    setRecorderMessage(undefined);
  }, []);

  useEffect(() => {
    if (!recorderOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !savingDraft) {
        event.preventDefault();
        closeRecorder();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeRecorder, recorderOpen, savingDraft]);

  const openRecorder = (): void => {
    recordSession.current += 1;
    recordQueue.current = Promise.resolve();
    setRecorderSerial(readyDevices[0]?.serial ?? "");
    setDraftSteps([]);
    setDraftName("");
    setRecorderMessage(undefined);
    setStatus(undefined);
    setRecording(readyDevices.length > 0);
    setRecorderOpen(true);
  };

  const chooseRecorderDevice = (serial: string): void => {
    recordSession.current += 1;
    recordQueue.current = Promise.resolve();
    setRecorderSerial(serial);
    setDraftSteps([]);
    setRecorderMessage(undefined);
    setRecording(serial !== "");
  };

  const onRecordedStep = useCallback(
    (step: MacroStep) => {
      const serial = recorderSerial;
      if (serial === "") return;
      const session = recordSession.current;
      recordQueue.current = recordQueue.current.then(async () => {
        if (recordSession.current !== session) return;
        let finalStep = step;
        if (step.kind === "tap" || step.kind === "swipe") {
          const point: NormalizedPoint = step.kind === "tap" ? step.position : step.from;
          try {
            const target = await window.ghosthands.macroTargetAt(serial, point);
            if (target !== undefined) finalStep = { ...step, target };
          } catch {
            // Keep the stored position when no target is available.
          }
        }
        if (recordSession.current !== session) return;
        setDraftSteps((previous) => appendRecordedStep(previous, finalStep));
      });
    },
    [recorderSerial],
  );

  const saveDraft = async (): Promise<void> => {
    const name = draftName.trim();
    if (name === "" || draftSteps.length === 0) return;
    setSavingDraft(true);
    setRecorderMessage(undefined);
    const saved = await macros.saveNew(name, draftSteps);
    setSavingDraft(false);
    if (saved) {
      closeRecorder();
      setStatus({ ok: true, text: `Saved ${name}.` });
    } else {
      setRecorderMessage({ ok: false, text: "Could not save the macro. Check the name and try again." });
    }
  };

  const runMacro = async (macro: Macro): Promise<void> => {
    const serial = runSerialForMacro(macro.id, schedules.schedules, devices);
    if (serial === undefined) {
      setStatus({ ok: false, text: "Connect a device first. The macro needs a ready screen to run on." });
      return;
    }
    setRunningId(macro.id);
    setStatus(undefined);
    try {
      const result = await macros.run(serial, macro.id);
      setLocalRuns((current) => ({
        ...current,
        [macro.id]: { ok: result.ok, time: new Date().toISOString() },
      }));
      setStatus({ ok: result.ok, text: result.message });
    } catch (error) {
      setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setRunningId(undefined);
    }
  };

  const importMacro = async (): Promise<void> => {
    setStatus(undefined);
    const outcome = await macros.importNew();
    if (outcome.message !== "") setStatus({ ok: outcome.ok, text: outcome.message });
  };

  const exportMacro = async (macro: Macro): Promise<void> => {
    setStatus(undefined);
    const outcome = await macros.exportOne(macro.id);
    if (outcome.message !== "") setStatus({ ok: outcome.ok, text: outcome.message });
  };

  const startRename = (macro: Macro): void => {
    setRenaming(true);
    setRenameValue(macro.name);
    setDeleting(false);
  };

  const saveRename = async (macro: Macro): Promise<void> => {
    const name = renameValue.trim();
    if (name === "") return;
    if (await macros.update({ id: macro.id, name })) {
      setRenaming(false);
      setStatus({ ok: true, text: `Renamed to ${name}.` });
    }
  };

  const saveSteps = async (macro: Macro): Promise<void> => {
    if (editSteps.length === 0) return;
    if (await macros.update({ id: macro.id, steps: editSteps })) {
      clearStepEdits(macro.id);
      setStatus({ ok: true, text: `Saved ${editSteps.length} steps for ${macro.name}.` });
    }
  };

  const deleteMacro = async (macro: Macro): Promise<void> => {
    if (await macros.remove(macro.id)) {
      setDeleting(false);
      setSelectedId(undefined);
      clearStepEdits(macro.id);
      setStatus({ ok: true, text: `Deleted ${macro.name}.` });
    }
  };

  const stepsDirty =
    selectedMacro !== undefined &&
    stepEdits[selectedMacro.id] !== undefined &&
    JSON.stringify(editSteps) !== JSON.stringify(selectedMacro.steps);
  const paused = agents.state?.paused === true;
  const connected = agents.state?.connected ?? [];
  const recorderDevice =
    readyDevices.find((device) => device.serial === recorderSerial) ?? readyDevices[0];

  const toggleScheduleSerial = (serial: string): void => {
    setScheduleSerials((list) =>
      list.includes(serial) ? list.filter((item) => item !== serial) : [...list, serial],
    );
  };

  const createSchedule = async (): Promise<void> => {
    if (selectedMacro === undefined || scheduleSerials.length === 0) return;
    setScheduleStatus(undefined);
    const everyMinutes = Number(scheduleEvery);
    if (scheduleMode === "interval" && (!Number.isInteger(everyMinutes) || everyMinutes < 1 || everyMinutes > 1440)) {
      setScheduleStatus({ ok: false, text: "Enter minutes between 1 and 1440." });
      return;
    }
    const input: ScheduleInput =
      scheduleMode === "daily"
        ? { macroId: selectedMacro.id, mode: "daily", time: scheduleTime, serials: [...scheduleSerials] }
        : {
            macroId: selectedMacro.id,
            mode: "interval",
            everyMinutes,
            serials: [...scheduleSerials],
          };
    const ok = await schedules.create(input);
    if (ok) {
      setScheduleStatus({ ok: true, text: "Schedule saved." });
      setScheduleSerials([]);
    } else {
      setScheduleStatus({
        ok: false,
        text: "Could not save the schedule. Check the time and devices, then try again.",
      });
    }
  };

  const selectedSchedules =
    selectedMacro === undefined
      ? []
      : schedules.schedules.filter((schedule) => schedule.macroId === selectedMacro.id);

  return (
    <section className="ma-root" aria-label="Macros and agents">
      <div className="ma-page">
        <header className="ma-head">
          <div>
            <h1>Macros and agents</h1>
            <p>Recorded steps on your devices, and agents connected to Ghosthands.</p>
          </div>
          <button type="button" className="btn sm" onClick={onBack}>
            <Icon name="back" size="sm" />
            Back to canvas
          </button>
        </header>

        {status !== undefined && (
          <p className={status.ok ? "ma-status ok" : "ma-status fail"} role="status">
            {status.text}
          </p>
        )}
        {macros.error !== undefined && (
          <p className="ma-status fail" role="alert">
            {macros.error}
          </p>
        )}
        {schedules.error !== undefined && (
          <p className="ma-status fail" role="alert">
            {schedules.error}
          </p>
        )}

        <div className="ma-layout">
          <div className="ma-column">
            <div className="ma-section-head">
              <span className="ma-label">Macros</span>
              <div className="ma-actions">
                <button type="button" className="btn sm" onClick={() => void importMacro()}>
                  Import
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={readyDevices.length === 0}
                  title={
                    readyDevices.length === 0
                      ? "Connect an Android phone with USB debugging on to record a macro."
                      : "Record taps, swipes and typing on a phone screen."
                  }
                  onClick={openRecorder}
                >
                  Record a macro
                </button>
              </div>
            </div>

            {macros.macros.length === 0 ? (
              <div className="ma-empty">
                <strong>No macros saved yet</strong>
                <span>Press Record a macro, pick a phone and use its screen to capture a sequence of steps.</span>
              </div>
            ) : (
              <ul className="ma-list" aria-label="Macros">
                {macros.macros.map((macro) => {
                  const selected = macro.id === selectedMacro?.id;
                  const device = macroDeviceInfo(macro.id, schedules.schedules, devices);
                  const local = localRuns[macro.id];
                  const runLabel = runText(macro, agents.activity, local, now);
                  const canRun = runSerialForMacro(macro.id, schedules.schedules, devices) !== undefined;
                  return (
                    <li key={macro.id} className={`ma-macro-card${selected ? " selected" : ""}`}>
                      <button
                        type="button"
                        className="ma-macro-select"
                        aria-current={selected ? "true" : undefined}
                        onClick={() => selectMacro(macro.id)}
                      >
                        <span className="ma-macro-name">{macro.name}</span>
                        <span className="ma-macro-meta">
                          <span className="ma-device-chip">
                            <span className="ma-swatch ecto" aria-hidden="true" />
                            {device.label}
                          </span>
                          <span>{macroScheduleText(macro.id, schedules.schedules)}</span>
                        </span>
                        <span className="ma-last-run">{runLabel}</span>
                      </button>
                      <button
                        type="button"
                        className="btn sm primary ma-run-btn"
                        disabled={!canRun || runningId !== undefined}
                        title={canRun ? `Run ${macro.name}` : "Connect a ready device to run this macro."}
                        onClick={() => void runMacro(macro)}
                      >
                        <Icon name="play" size="sm" />
                        {runningId === macro.id ? "Running" : "Run"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="ma-hint">Macros run on schedule, or when you press Run.</p>
          </div>

          <div className="ma-column">
            {selectedMacro !== undefined ? (
              <section className="ma-card" aria-labelledby="ma-detail-title">
                <div className="ma-detail-head">
                  <div>
                    <h2 id="ma-detail-title" className="ma-detail-title">
                      {selectedMacro.name}
                    </h2>
                    <div className="ma-detail-meta">
                      <span className="ma-device-chip">
                        <span className="ma-swatch ecto" aria-hidden="true" />
                        {macroDeviceInfo(selectedMacro.id, schedules.schedules, devices).label}
                      </span>
                      <span>{macroScheduleText(selectedMacro.id, schedules.schedules)}</span>
                    </div>
                  </div>
                  <span className="ma-chip">
                    {selectedMacro.steps.length} step{selectedMacro.steps.length === 1 ? "" : "s"}
                  </span>
                </div>

                {renaming ? (
                  <div className="ma-rename-form">
                    <input
                      className="input"
                      type="text"
                      value={renameValue}
                      maxLength={100}
                      aria-label="New macro name"
                      onChange={(event) => setRenameValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void saveRename(selectedMacro);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={renameValue.trim() === ""}
                      onClick={() => void saveRename(selectedMacro)}
                    >
                      Save name
                    </button>
                    <button type="button" className="btn sm" onClick={() => setRenaming(false)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="ma-actions">
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={
                        runningId !== undefined ||
                        runSerialForMacro(selectedMacro.id, schedules.schedules, devices) === undefined
                      }
                      onClick={() => void runMacro(selectedMacro)}
                    >
                      <Icon name="play" size="sm" />
                      {runningId === selectedMacro.id ? "Running" : "Run"}
                    </button>
                    <button type="button" className="btn sm" onClick={() => startRename(selectedMacro)}>
                      Rename
                    </button>
                    <button type="button" className="btn sm" onClick={() => void exportMacro(selectedMacro)}>
                      Export
                    </button>
                    <button
                      type="button"
                      className="btn sm danger"
                      onClick={() => {
                        setDeleting(true);
                        setRenaming(false);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}

                {deleting && (
                  <div className="ma-confirm">
                    <p>Delete {selectedMacro.name}? This cannot be undone.</p>
                    <div className="ma-actions">
                      <button type="button" className="btn sm" onClick={() => setDeleting(false)}>
                        Cancel
                      </button>
                      <button type="button" className="btn sm danger" onClick={() => void deleteMacro(selectedMacro)}>
                        Delete macro
                      </button>
                    </div>
                  </div>
                )}

                <div className="ma-steps-head">
                  <span className="ma-label">Recorded steps</span>
                  <span className="ma-last-run">
                    {macroDeviceInfo(selectedMacro.id, schedules.schedules, devices).label}
                  </span>
                </div>
                <StepEditor steps={editSteps} onChange={setEditSteps} />
                {stepsDirty && (
                  <div className="ma-actions">
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={editSteps.length === 0}
                      onClick={() => void saveSteps(selectedMacro)}
                    >
                      Save steps
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        clearStepEdits(selectedMacro.id);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <details className="ma-schedule-details">
                  <summary>Schedule</summary>
                  {selectedSchedules.length > 0 && (
                    <ul className="ma-schedule-list">
                      {selectedSchedules.map((schedule) => {
                        const names = schedule.serials.map((serial) => {
                          const device = devices.find((item) => item.serial === serial);
                          return device === undefined ? serial : displayName(device);
                        });
                        return (
                          <li key={schedule.id} className="ma-schedule-row">
                            <div className="ma-schedule-copy">
                              <span>{describeSchedule(schedule)}</span>
                              <span className="ma-last-run">{names.join(", ")}</span>
                            </div>
                            <div className="ma-actions">
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() =>
                                  void schedules.setEnabled({ id: schedule.id, enabled: !schedule.enabled })
                                }
                              >
                                {schedule.enabled ? "Disable" : "Enable"}
                              </button>
                              <button
                                type="button"
                                className="btn xs danger"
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
                  <div className="ma-schedule-form">
                    <label className="ma-field">
                      Runs
                      <select
                        className="input"
                        value={scheduleMode}
                        onChange={(event) =>
                          setScheduleMode(event.target.value === "interval" ? "interval" : "daily")
                        }
                      >
                        <option value="daily">Daily at a time</option>
                        <option value="interval">Every N minutes</option>
                      </select>
                    </label>
                    {scheduleMode === "daily" ? (
                      <label className="ma-field">
                        Time
                        <input
                          className="input"
                          type="time"
                          value={scheduleTime}
                          onChange={(event) => setScheduleTime(event.target.value)}
                        />
                      </label>
                    ) : (
                      <label className="ma-field">
                        Every minutes
                        <input
                          className="input"
                          type="number"
                          min={1}
                          max={1440}
                          value={scheduleEvery}
                          onChange={(event) => setScheduleEvery(event.target.value)}
                        />
                      </label>
                    )}
                  </div>
                  <fieldset className="ma-schedule-devices">
                    <legend className="ma-label">Devices</legend>
                    {devices.length === 0 ? (
                      <span className="ma-hint">No devices are connected.</span>
                    ) : (
                      devices.map((device) => (
                        <label key={device.serial} className="ma-checkbox-row">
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
                  <div className="ma-actions">
                    <button
                      type="button"
                      className="btn sm"
                      disabled={
                        scheduleSerials.length === 0 ||
                        (scheduleMode === "daily" && scheduleTime.trim() === "")
                      }
                      onClick={() => void createSchedule()}
                    >
                      Add schedule
                    </button>
                  </div>
                  {scheduleStatus !== undefined && (
                    <p className={scheduleStatus.ok ? "ma-status ok" : "ma-status fail"} role="status">
                      {scheduleStatus.text}
                    </p>
                  )}
                </details>
              </section>
            ) : (
              <div className="ma-empty">
                <strong>Choose a macro</strong>
                <span>Select a macro to see its recorded steps, or record a new one.</span>
              </div>
            )}

            <section className="ma-card" aria-labelledby="ma-agents-title">
              <div className="ma-section-head">
                <h2 id="ma-agents-title" className="ma-label ma-section-title">
                  Connected agents
                </h2>
                {paused && <span className="ma-chip paused">Paused</span>}
              </div>
              {agents.state === undefined ? (
                <p className="ma-hint">Reading connected agents.</p>
              ) : connected.length === 0 ? (
                <p className="ma-hint">
                  No agents connected. Add an agent token in Settings, Agents and permissions, then connect your client.
                </p>
              ) : (
                <ul className="ma-agent-list" aria-label="Connected agents">
                  {connected.map((agent) => {
                    const task = agentTaskStatus(agent.nickname, agents.activity, now);
                    const running = task.running && !paused;
                    return (
                      <li key={`${agent.nickname}-${agent.slot}`} className="ma-agent-card">
                        <span
                          className="ma-swatch"
                          style={{ background: `var(--agent-${agent.slot})` }}
                          aria-hidden="true"
                        />
                        <div className="ma-agent-copy">
                          <div className="ma-agent-line">
                            <span className="ma-agent-name">{agent.nickname}</span>
                            <span className={`ma-chip ${paused ? "paused" : task.running ? "running" : ""}`}>
                              {paused ? "Paused" : task.status}
                            </span>
                            {agent.verified === true && <span className="ma-chip">verified</span>}
                          </div>
                          <span className="ma-agent-task">{task.task}</span>
                        </div>
                        {running && (
                          <button
                            type="button"
                            className="btn sm"
                            title="Pauses all agents and macros until you resume."
                            onClick={() => void window.ghosthands.setPaused(true)}
                          >
                            <Icon name="pause" size="sm" />
                            Pause
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>

      {recorderOpen && (
        <div className="dialog-backdrop" role="presentation">
          <div
            className="ma-recorder-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ma-recorder-title"
          >
            <header className="ma-recorder-head">
              <div>
                <span className="ma-label">Macro recorder</span>
                <h2 id="ma-recorder-title" className="heading">
                  Record a macro
                </h2>
              </div>
              <button type="button" className="icon-btn" aria-label="Close recorder" onClick={closeRecorder}>
                <Icon name="x" />
              </button>
            </header>

            {readyDevices.length === 0 ? (
              <div className="ma-empty">
                <strong>No ready Android phone</strong>
                <span>Connect a phone with USB debugging on and authorize this PC, then open the recorder again.</span>
              </div>
            ) : (
              <div className="ma-recorder-body">
                <div className="ma-recorder-left">
                  <label className="ma-field">
                    Record on
                    <select
                      className="input"
                      value={recorderSerial}
                      disabled={savingDraft}
                      onChange={(event) => chooseRecorderDevice(event.target.value)}
                    >
                      {readyDevices.map((device) => (
                        <option key={device.serial} value={device.serial}>
                          {displayName(device)} ({device.serial})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="ma-actions">
                    {recording ? (
                      <button type="button" className="btn sm" disabled={savingDraft} onClick={() => setRecording(false)}>
                        Stop recording
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={recorderSerial === "" || savingDraft}
                        onClick={() => setRecording(true)}
                      >
                        Start recording
                      </button>
                    )}
                    {recording && (
                      <p className="ma-recording-line" role="status">
                        <span className="ma-recording-dot" aria-hidden="true" />
                        Recording taps, swipes and typing on the screen
                      </p>
                    )}
                  </div>
                  {recorderDevice !== undefined && (
                    <div className="ma-recorder-screen">
                      <ScreenView
                        key={recorderDevice.serial}
                        serial={recorderDevice.serial}
                        name={displayName(recorderDevice)}
                        record={{ active: recording, onStep: onRecordedStep }}
                      />
                    </div>
                  )}
                </div>

                <div className="ma-recorder-right">
                  <div className="ma-section-head">
                    <span className="ma-label">Recorded steps</span>
                    <span className="ma-last-run">
                      {draftSteps.length} step{draftSteps.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <StepEditor steps={draftSteps} onChange={setDraftSteps} disabled={savingDraft} />
                  <label className="ma-field">
                    Macro name
                    <input
                      className="input"
                      type="text"
                      value={draftName}
                      maxLength={100}
                      placeholder="Morning check"
                      disabled={savingDraft}
                      onChange={(event) => setDraftName(event.target.value)}
                    />
                  </label>
                  {recorderMessage !== undefined && (
                    <p className={recorderMessage.ok ? "ma-status ok" : "ma-status fail"} role="status">
                      {recorderMessage.text}
                    </p>
                  )}
                  <div className="ma-actions">
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={savingDraft || draftName.trim() === "" || draftSteps.length === 0}
                      onClick={() => void saveDraft()}
                    >
                      {savingDraft ? "Saving" : "Save macro"}
                    </button>
                    <button type="button" className="btn sm" disabled={savingDraft} onClick={closeRecorder}>
                      Discard
                    </button>
                  </div>
                  <p className="ma-hint">
                    Each step stores the element under your finger when a UI tree is available, with the position as a
                    fallback.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
