import { useCallback, useEffect, useRef, useState } from "react";
import type { UpdateMacroInput } from "../../../shared/api.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import {
  DEFAULT_MACRO_DEVICES,
  type Macro,
  type MacroDeviceSlot,
  type MacroDraft,
  type MacroRunProgress,
  type MacroStep,
} from "../../../shared/macros.js";
import type { DeviceLook } from "../../../shared/looks.js";
import { Icon, type IconName } from "../Icons";
import { resolveDeviceLook } from "../lookUtils";
import type { SessionRailItem } from "../sessionRail";
import { type SchedulesView, useSchedules } from "../useSchedules";
import type { MacrosView } from "../useMacros";
import { ToolSidebar } from "../tools/ToolSidebar";
import {
  MACRO_KIND_LABELS,
  defaultScheduleSelection,
  failedStepIndex,
  filterMacros,
  groupMacros,
  isPasswordLikeName,
  macroDeviceKinds,
  macroKindIcon,
  macroQuietLine,
  macroSchemaProblem,
  macroStepCountText,
  macroStepDevice,
  missingBlanks,
  panelStepInstruction,
  findMacro,
  planMacroRun,
  resolveRunChoices,
  runProgressLine,
  runProgressPercent,
  scheduleInputsFor,
  scheduleLine,
  scheduleUnavailable,
  splitBlanks,
  type MacroPanelTarget,
  type MacroRunContext,
  type MacroRunPlan,
} from "./model";
import { StepFields } from "./StepFields";
import { allowedStepKinds, defaultStep, keptDraftSteps, moveItem, STEP_KIND_LABELS, toggleUnticked } from "./steps";
import type { MacroRecordingView } from "./useMacroRecording";
import "./macros.css";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function slotForStep(devices: readonly MacroDeviceSlot[], step: Pick<MacroStep, "on">): MacroDeviceSlot | undefined {
  return macroStepDevice({ devices }, step);
}

function stepTextFor(devices: readonly MacroDeviceSlot[], step: MacroStep): string {
  const slot = slotForStep(devices, step);
  return panelStepInstruction(step, slot?.kind ?? devices[0]?.kind ?? "phone");
}

/** One instruction line with named blanks drawn as small chips instead of braces. */
function InstructionText({ text }: { readonly text: string }) {
  const parts = splitBlanks(text);
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "blank" ? (
          <span key={`${index}-${part.name}`} className="mac-blank-chip" aria-label={`Blank ${part.name}`}>
            {part.name}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

interface MenuAction {
  readonly label: string;
  readonly icon: IconName;
  readonly danger?: boolean | undefined;
  readonly onClick: () => void;
}

/** A small three-dots menu that closes on Escape or a click outside. */
function MoreMenu({ label, items }: { readonly label: string; readonly items: readonly MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && ref.current?.contains(event.target) !== true) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  return (
    <div className="mac-menu-wrap" ref={ref}>
      <button
        type="button"
        className="icon-btn sm"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" size="sm" />
      </button>
      {open && (
        <div className="menu mac-menu" role="menu" aria-label={label}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              className={item.danger === true ? "menu-item mac-menu-danger" : "menu-item"}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              <Icon name={item.icon} size="sm" />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function deviceLabel(device: Device, looks: Readonly<Record<string, DeviceLook>> | undefined): string {
  const look = resolveDeviceLook(device, looks);
  return look.nickname.trim() === "" ? displayName(device) : look.nickname;
}

function buildContext(
  selectedTarget: MacroPanelTarget | undefined,
  selectedDeviceKey: string | undefined,
  selectedDisplay: string | undefined,
  devices: readonly Device[],
  looks: Readonly<Record<string, DeviceLook>> | undefined,
  sessions: readonly SessionRailItem[],
  savedSessions: readonly string[],
): MacroRunContext {
  return {
    selectedTarget,
    selectedDeviceKey,
    selectedDisplay,
    phones: devices.filter(isReady).map((device) => ({
      serial: device.serial,
      name: deviceLabel(device, looks),
      ...(selectedTarget?.kind === "phone" && selectedDeviceKey === device.serial && selectedDisplay !== undefined
        ? { display: selectedDisplay }
        : {}),
    })),
    browsers: sessions
      .filter((item) => item.kind === "browser")
      .map((item) => ({ id: item.deviceKey, name: item.name, ...(item.scope === undefined ? {} : { scope: item.scope }) })),
    apps: sessions
      .filter((item) => item.kind === "app")
      .map((item) => ({ id: item.deviceKey, name: item.name, ...(item.scope === undefined ? {} : { scope: item.scope }) })),
    savedSessions,
  };
}

interface RunPrompt {
  readonly macroId: string;
  readonly plan: MacroRunPlan;
  readonly selections: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, string>>;
}

interface PendingRun {
  readonly runId: string;
  readonly macroId: string;
  readonly macroName: string;
}

interface EditRow {
  readonly key: number;
  readonly step: MacroStep;
}

let nextEditRowKey = 0;

function EditRowKeyed(step: MacroStep): EditRow {
  const key = nextEditRowKey;
  nextEditRowKey += 1;
  return { key, step };
}

function RunControls({
  macro,
  run,
  pending,
  onStop,
  onOpenStep,
}: {
  readonly macro: Macro;
  readonly run: MacroRunProgress | undefined;
  readonly pending: PendingRun | undefined;
  readonly onStop: (runId: string) => void;
  readonly onOpenStep: (macro: Macro, run: MacroRunProgress) => void;
}) {
  if (run === undefined && pending === undefined) return null;
  if (run === undefined && pending !== undefined) {
    return (
      <div className="mac-run-state is-running">
        <div className="mac-run-line">
          <span className="mac-run-text" role="status">
            Starting.
          </span>
          <button type="button" className="btn xs" onClick={() => onStop(pending.runId)}>
            Stop
          </button>
        </div>
      </div>
    );
  }
  if (run === undefined) return null;
  const failed = failedStepIndex(run, macro);
  const now = run.state === "done" ? run.totalSteps : run.step;
  return (
    <div className={`mac-run-state is-${run.state}`}>
      <div className="mac-run-line">
        <span className="mac-run-text" role="status">
          <InstructionText text={runProgressLine(run, macro)} />
        </span>
        {run.state === "running" && (
          <button type="button" className="btn xs" onClick={() => onStop(run.runId)}>
            Stop
          </button>
        )}
      </div>
      <div
        className="mac-progress"
        role="progressbar"
        aria-label={`${macro.name} progress`}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, run.totalSteps)}
        aria-valuenow={Math.min(Math.max(0, now), Math.max(1, run.totalSteps))}
      >
        <span style={{ width: `${runProgressPercent(run)}%` }} />
      </div>
      {failed !== undefined && (
        <button type="button" className="btn xs mac-open-step" onClick={() => onOpenStep(macro, run)}>
          Open the step
        </button>
      )}
    </div>
  );
}

function RunPromptCard({
  macro,
  prompt,
  onSelection,
  onParam,
  onSubmit,
  onCancel,
}: {
  readonly macro: Macro;
  readonly prompt: RunPrompt;
  readonly onSelection: (slotId: string, device: string) => void;
  readonly onParam: (name: string, value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
}) {
  const missing = missingBlanks(prompt.plan.blanks, prompt.params);
  const choiceSlots = prompt.plan.slots.filter((slot) => slot.needsChoice);
  return (
    <div className="mac-run-prompt" role="group" aria-label={`Run ${macro.name}`}>
      <div className="mac-run-prompt-head">
        <strong>Run {macro.name}</strong>
      </div>
      {choiceSlots.map((slotPlan) => (
        <label key={slotPlan.slot.id} className="mac-field">
          <span>
            {slotPlan.slot.kind === "phone"
              ? "Phone"
              : slotPlan.slot.kind === "browser"
                ? "Browser"
                : "Program"}
            {slotPlan.slot.id !== slotPlan.slot.kind ? ` for ${slotPlan.slot.id}` : ""}
          </span>
          <select
            className="input"
            value={prompt.selections[slotPlan.slot.id] ?? ""}
            onChange={(event) => onSelection(slotPlan.slot.id, event.target.value)}
          >
            {slotPlan.candidates.map((candidate) => (
              <option key={candidate.device} value={candidate.device}>
                {candidate.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {prompt.plan.blanks.length > 0 && (
        <p className="mac-field-hint">Blanks are asked for here and are not saved.</p>
      )}
      {prompt.plan.blanks.map((name) => (
        <label key={name} className="mac-field">
          <span>{name}</span>
          <input
            className="input"
            type={isPasswordLikeName(name) ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder="Needed for this run"
            value={prompt.params[name] ?? ""}
            onChange={(event) => onParam(name, event.target.value)}
          />
        </label>
      ))}
      {missing.length > 0 && (
        <p className="mac-field-hint">
          Fill in {missing.length === 1 ? missing[0] : `${missing.length} blanks`} to run.
        </p>
      )}
      <div className="mac-actions">
        <button type="button" className="btn sm active" disabled={missing.length > 0} onClick={onSubmit}>
          Run
        </button>
        <button type="button" className="btn sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function StepIconFor({
  devices,
  step,
}: {
  readonly devices: readonly MacroDeviceSlot[];
  readonly step: Pick<MacroStep, "on">;
}) {
  if (devices.length < 2) return null;
  const slot = slotForStep(devices, step);
  if (slot === undefined) return null;
  return (
    <span className="mac-step-device" title={MACRO_KIND_LABELS[slot.kind]}>
      <Icon name={macroKindIcon(slot.kind)} size="xs" />
      <span className="sr-only">{MACRO_KIND_LABELS[slot.kind]}</span>
    </span>
  );
}

function ReadingSteps({
  devices,
  steps,
}: {
  readonly devices: readonly MacroDeviceSlot[];
  readonly steps: readonly MacroStep[];
}) {
  return (
    <ol className="mac-reading-steps">
      {steps.map((step, index) => (
        <li key={`${index}-${step.kind}`} className="mac-reading-step">
          <span className="mac-step-num">{index + 1}</span>
          <StepIconFor devices={devices} step={step} />
          <span className="mac-step-instruction">
            <InstructionText text={stepTextFor(devices, step)} />
          </span>
        </li>
      ))}
    </ol>
  );
}

function RecordingView({
  recording,
  onStop,
}: {
  readonly recording: MacroRecordingView;
  readonly onStop: () => void;
}) {
  const draft = recording.state.draft;
  const steps = draft?.steps ?? [];
  return (
    <section className="mac-recording" aria-label="Recording">
      <div className="mac-recording-head">
        <span className="mac-rec-dot" aria-hidden="true" />
        <strong>Recording</strong>
        <button type="button" className="btn sm" disabled={recording.busy} onClick={onStop}>
          Stop
        </button>
      </div>
      <p className="hint">Use the panels of any device. Steps show up here as you go.</p>
      {steps.length === 0 ? (
        <p className="mac-empty-line">No steps yet. Use a device's panel to start.</p>
      ) : (
        <ReadingSteps devices={draft?.devices ?? DEFAULT_MACRO_DEVICES} steps={steps} />
      )}
      {draft !== undefined && draft.notes.length > 0 && (
        <ul className="mac-notes" aria-label="Notes">
          {draft.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DraftView({
  draft,
  source,
  targetName,
  name,
  about,
  unticked,
  saving,
  onName,
  onAbout,
  onToggle,
  onSave,
  onDiscard,
}: {
  readonly draft: MacroDraft;
  readonly source: "last" | "record";
  readonly targetName: string;
  readonly name: string;
  readonly about: string;
  readonly unticked: ReadonlySet<number>;
  readonly saving: boolean;
  readonly onName: (value: string) => void;
  readonly onAbout: (value: string) => void;
  readonly onToggle: (index: number) => void;
  readonly onSave: () => void;
  readonly onDiscard: () => void;
}) {
  const devices = draft.devices.length > 0 ? draft.devices : DEFAULT_MACRO_DEVICES;
  const kept = keptDraftSteps(draft.steps, unticked);
  const empty = draft.steps.length === 0;
  return (
    <section className="mac-draft" aria-label="New macro">
      <div className="mac-section-head">
        <span className="mac-section-title">{source === "last" ? "Last steps" : "Recorded steps"}</span>
        {!empty && <span className="small muted">{macroStepCountText(kept.length)}</span>}
      </div>
      {empty ? (
        <p className="mac-empty-line">
          {source === "last"
            ? `No recent steps on ${targetName}. Use its panel for a moment, then try Use the last steps again.`
            : "No steps were recorded. Press Record and use a device's panel to capture steps."}
        </p>
      ) : (
        <div className="mac-field">
          <span>Name</span>
          <input
            className="input"
            type="text"
            maxLength={100}
            placeholder="Morning check"
            value={name}
            disabled={saving}
            onChange={(event) => onName(event.target.value)}
          />
        </div>
      )}
      {!empty && (
        <>
          <label className="mac-field">
            <span>Description (optional)</span>
            <textarea
              className="input mac-textarea"
              rows={2}
              maxLength={300}
              placeholder="What this macro is for"
              value={about}
              disabled={saving}
              onChange={(event) => onAbout(event.target.value)}
            />
          </label>
          <div className="mac-draft-steps-head">
            <span className="mac-field-heading">Steps</span>
            <span className="mac-field-hint">Untick any step you do not want to keep.</span>
          </div>
          <ol className="mac-draft-steps">
            {draft.steps.map((step, index) => {
              const checked = !unticked.has(index);
              return (
                <li key={`${index}-${step.kind}`} className={checked ? "mac-draft-step" : "mac-draft-step is-off"}>
                  <label className="mac-draft-step-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={saving}
                      onChange={() => onToggle(index)}
                    />
                    <span className="mac-step-num">{index + 1}</span>
                    <StepIconFor devices={devices} step={step} />
                    <span className="mac-step-instruction">
                      <InstructionText text={stepTextFor(devices, step)} />
                    </span>
                  </label>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {draft.notes.length > 0 && (
        <ul className="mac-notes" aria-label="Notes">
          {draft.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <div className="mac-actions">
        {!empty && (
          <button
            type="button"
            className="btn sm primary"
            disabled={saving || name.trim() === "" || kept.length === 0}
            onClick={onSave}
          >
            {saving ? "Saving" : "Save"}
          </button>
        )}
        <button type="button" className="btn sm" disabled={saving} onClick={onDiscard}>
          Discard
        </button>
      </div>
    </section>
  );
}

interface ScheduleOption {
  readonly value: string;
  readonly label: string;
}

function scheduleOptionsForSlot(
  slot: MacroDeviceSlot,
  devices: readonly Device[],
  looks: Readonly<Record<string, DeviceLook>> | undefined,
  savedSessions: readonly string[],
): ScheduleOption[] {
  if (slot.kind === "phone") {
    return devices.map((device) => ({ value: device.serial, label: deviceLabel(device, looks) }));
  }
  if (slot.kind === "browser") {
    return [
      { value: "new", label: "Empty browser" },
      ...savedSessions.map((name) => ({ value: `saved:${name}`, label: `Saved session: ${name}` })),
    ];
  }
  return [];
}

function ScheduleSection({
  macro,
  schedules,
  devices,
  looks,
  savedSessions,
  nameFor,
}: {
  readonly macro: Macro;
  readonly schedules: SchedulesView;
  readonly devices: readonly Device[];
  readonly looks: Readonly<Record<string, DeviceLook>> | undefined;
  readonly savedSessions: readonly string[];
  readonly nameFor: (serial: string) => string;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState<"daily" | "interval">("daily");
  const [time, setTime] = useState("09:00");
  const [every, setEvery] = useState("30");
  const [selections, setSelections] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [saving, setSaving] = useState(false);
  const matching = schedules.schedules.filter((schedule) => schedule.macroId === macro.id);
  const optionsBySlot = macro.devices.map((slot) => ({
    slot,
    options: scheduleOptionsForSlot(slot, devices, looks, savedSessions),
  }));
  const slotChosen = (slotId: string): readonly string[] => selections[slotId] ?? [];
  const toggleChoice = (slotId: string, value: string): void => {
    setSelections((current) => {
      const list = current[slotId] ?? [];
      return {
        ...current,
        [slotId]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value],
      };
    });
  };
  const chooseSingle = (slotId: string, value: string): void => {
    setSelections((current) => ({ ...current, [slotId]: [value] }));
  };
  const openForm = (): void => {
    const initial: Record<string, readonly string[]> = {};
    for (const { slot, options } of optionsBySlot) {
      const selected = defaultScheduleSelection(options);
      if (selected.length > 0) initial[slot.id] = selected;
    }
    setSelections(initial);
    setFormOpen(true);
  };
  const hasChoice = macro.devices.length > 0 && macro.devices.every((slot) => slotChosen(slot.id).length > 0);
  const create = async (): Promise<void> => {
    if (!hasChoice) return;
    const everyMinutes = Number(every);
    if (mode === "interval" && (!Number.isInteger(everyMinutes) || everyMinutes < 1 || everyMinutes > 1440)) {
      setMessage({ ok: false, text: "Enter minutes between 1 and 1440." });
      return;
    }
    if (mode === "daily" && time.trim() === "") {
      setMessage({ ok: false, text: "Choose a time of day." });
      return;
    }
    const timing =
      mode === "daily"
        ? { mode: "daily" as const, time }
        : { mode: "interval" as const, everyMinutes };
    const inputs = scheduleInputsFor(macro, selections, timing);
    if (inputs.length === 0) return;
    setSaving(true);
    setMessage(undefined);
    let saved = 0;
    for (const input of inputs) {
      if (!(await schedules.create(input))) break;
      saved += 1;
    }
    setSaving(false);
    if (saved === inputs.length) {
      setMessage({ ok: true, text: saved === 1 ? "Schedule saved." : `${saved} schedules saved.` });
      setSelections({});
      setFormOpen(false);
    } else {
      setMessage({ ok: false, text: "Could not save the schedule. Check the time and devices, then try again." });
    }
  };
  const slotLegend = (slot: MacroDeviceSlot): string => {
    if (macro.devices.length > 1) return `${slot.id} · ${MACRO_KIND_LABELS[slot.kind]}`;
    if (slot.kind === "phone") return "Phones";
    return MACRO_KIND_LABELS[slot.kind];
  };
  return (
    <section className="mac-schedule" aria-label="Schedule">
      <div className="mac-section-head">
        <span className="mac-section-title">Schedule</span>
        <span className="small muted">
          {matching.length === 0 ? "None" : matching.length === 1 ? "1 schedule" : `${matching.length} schedules`}
        </span>
      </div>
      {schedules.error !== undefined && (
        <p className="mac-status fail" role="alert">
          {schedules.error}
        </p>
      )}
      {matching.length > 0 && (
        <ul className="mac-schedule-list">
          {matching.map((schedule) => {
            const unavailable = scheduleUnavailable(schedule, macro);
            const line = scheduleLine(schedule, macro, nameFor);
            const canSwitch = !unavailable || schedule.enabled;
            return (
              <li key={schedule.id} className="mac-schedule-row">
                <span className="mac-schedule-line">{line}</span>
                <div className="mac-schedule-actions">
                  <label
                    className="mac-sched-switch"
                    title={
                      canSwitch
                        ? schedule.enabled
                          ? "Turn off"
                          : "Turn on"
                        : "This browser was closed. It can't be switched on again."
                    }
                  >
                    <input
                      className="switch-input"
                      type="checkbox"
                      checked={schedule.enabled}
                      disabled={!canSwitch}
                      aria-label={`${line} is ${schedule.enabled ? "on" : "off"}${!canSwitch ? ", can't be switched on" : ""}`}
                      onChange={() =>
                        void schedules.setEnabled({ id: schedule.id, enabled: !schedule.enabled })
                      }
                    />
                    <span className="switch" aria-hidden="true" />
                  </label>
                  <button
                    type="button"
                    className="btn xs"
                    aria-label={`Delete schedule ${line}`}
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
      {formOpen ? (
        <div className="mac-schedule-form">
          <div className="mac-field-grid">
            <label className="mac-field">
              <span>Runs</span>
              <select
                className="input"
                value={mode}
                onChange={(event) => setMode(event.target.value === "interval" ? "interval" : "daily")}
              >
                <option value="daily">Daily at a time</option>
                <option value="interval">Every N minutes</option>
              </select>
            </label>
            {mode === "daily" ? (
              <label className="mac-field">
                <span>Time</span>
                <input
                  className="input"
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                />
              </label>
            ) : (
              <label className="mac-field">
                <span>Every minutes</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={1440}
                  value={every}
                  onChange={(event) => setEvery(event.target.value)}
                />
              </label>
            )}
          </div>
          {optionsBySlot.map(({ slot, options }) => (
            <fieldset key={slot.id} className="mac-schedule-devices">
              <legend>{slotLegend(slot)}</legend>
              {options.length === 0 ? (
                <span className="small muted">
                  {slot.kind === "desktop"
                    ? "Programs can't be scheduled. Run this macro from the panel."
                    : "No phones are connected."}
                </span>
              ) : slot.kind === "phone" ? (
                options.map((option) => (
                  <label key={option.value} className="mac-check">
                    <input
                      type="checkbox"
                      checked={slotChosen(slot.id).includes(option.value)}
                      onChange={() => toggleChoice(slot.id, option.value)}
                    />
                    {option.label}
                  </label>
                ))
              ) : (
                options.map((option) => (
                  <label key={option.value} className="mac-check">
                    <input
                      type="radio"
                      name={`schedule-device-${slot.id}`}
                      checked={slotChosen(slot.id).includes(option.value)}
                      onChange={() => chooseSingle(slot.id, option.value)}
                    />
                    {option.label}
                  </label>
                ))
              )}
            </fieldset>
          ))}
          <div className="mac-actions">
            <button type="button" className="btn sm" disabled={saving || !hasChoice} onClick={() => void create()}>
              {saving ? "Saving" : "Add schedule"}
            </button>
            <button type="button" className="btn sm" disabled={saving} onClick={() => setFormOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mac-actions">
          <button type="button" className="btn sm" onClick={openForm}>
            Add a schedule
          </button>
        </div>
      )}
      {message !== undefined && (
        <p className={message.ok ? "mac-status ok" : "mac-status fail"} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}

function MacroDetail({
  macro,
  macros,
  schedules,
  devices,
  looks,
  savedSessions,
  nameFor,
  focusStepIndex,
  onBack,
  onNotice,
  onDeleted,
  run,
  pending,
  prompt,
  onRun,
  onStop,
  onOpenStep,
  onSelection,
  onParam,
  onSubmitPrompt,
  onCancelPrompt,
}: {
  readonly macro: Macro;
  readonly macros: MacrosView;
  readonly schedules: SchedulesView;
  readonly devices: readonly Device[];
  readonly looks: Readonly<Record<string, DeviceLook>> | undefined;
  readonly savedSessions: readonly string[];
  readonly nameFor: (serial: string) => string;
  readonly focusStepIndex: number | undefined;
  readonly onBack: () => void;
  readonly onNotice: (notice: { readonly ok: boolean; readonly text: string } | undefined) => void;
  readonly onDeleted: (macro: Macro) => void;
  readonly run: MacroRunProgress | undefined;
  readonly pending: PendingRun | undefined;
  readonly prompt: RunPrompt | undefined;
  readonly onRun: (macro: Macro) => void;
  readonly onStop: (runId: string) => void;
  readonly onOpenStep: (macro: Macro, run: MacroRunProgress) => void;
  readonly onSelection: (slotId: string, device: string) => void;
  readonly onParam: (name: string, value: string) => void;
  readonly onSubmitPrompt: () => void;
  readonly onCancelPrompt: () => void;
}) {
  const [editing, setEditing] = useState(focusStepIndex !== undefined);
  const [rows, setRows] = useState<EditRow[]>(() =>
    focusStepIndex !== undefined ? macro.steps.map(EditRowKeyed) : [],
  );
  const [openStepKey, setOpenStepKey] = useState<number | undefined>(() => rows[focusStepIndex ?? -1]?.key);
  const [editAbout, setEditAbout] = useState(macro.about ?? "");
  const [problems, setProblems] = useState<Readonly<Record<number, string>>>({});
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(macro.name);
  const [savingRename, setSavingRename] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addSlot, setAddSlot] = useState(macro.devices[0]?.id ?? "");
  const [addKind, setAddKind] = useState("tap");
  const [highlight, setHighlight] = useState<number | undefined>(focusStepIndex);

  useEffect(() => {
    if (highlight === undefined) return;
    const element = document.getElementById(`mac-edit-step-${highlight}`);
    element?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  const startEditing = (stepIndex?: number): void => {
    const nextRows = macro.steps.map(EditRowKeyed);
    setRows(nextRows);
    setOpenStepKey(stepIndex === undefined ? undefined : nextRows[stepIndex]?.key);
    setEditAbout(macro.about ?? "");
    setProblems({});
    setEditing(true);
    setHighlight(stepIndex);
    onNotice(undefined);
  };

  const stopEditing = (): void => {
    setEditing(false);
    setProblems({});
    setHighlight(undefined);
    setOpenStepKey(undefined);
    setEditAbout(macro.about ?? "");
  };

  const startRename = (): void => {
    setRenameValue(macro.name);
    setRenaming(true);
    setConfirmDelete(false);
  };

  const saveRename = async (): Promise<void> => {
    const name = renameValue.trim();
    if (name === "") return;
    setSavingRename(true);
    const ok = await macros.update({ id: macro.id, name });
    setSavingRename(false);
    if (ok) {
      setRenaming(false);
      onNotice({ ok: true, text: `Renamed to ${name}.` });
    }
  };

  const changeRow = (key: number, step: MacroStep): void => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, step } : row)));
  };

  const problemForRow = useCallback((key: number, problem: string | undefined): void => {
    setProblems((current) => {
      if (problem === undefined) {
        if (!(key in current)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      }
      if (current[key] === problem) return current;
      return { ...current, [key]: problem };
    });
  }, []);

  const removeRow = (index: number): void => {
    const row = rows[index];
    if (row === undefined) return;
    setRows(rows.filter((_item, position) => position !== index));
    if (openStepKey === row.key) setOpenStepKey(undefined);
    setProblems((current) => {
      if (!(row.key in current)) return current;
      const next = { ...current };
      delete next[row.key];
      return next;
    });
  };

  const moveRow = (index: number, offset: -1 | 1): void => {
    setRows([...moveItem(rows, index, offset)]);
  };

  const addRow = (): void => {
    const slot = macro.devices.find((item) => item.id === addSlot) ?? macro.devices[0];
    if (slot === undefined || rows.length >= 200) return;
    const allowed = allowedStepKinds(slot.kind);
    const kind = allowed.find((item) => item === addKind) ?? allowed[0];
    if (kind === undefined) return;
    const step = defaultStep(kind, slot.kind, slot.id);
    const row = EditRowKeyed(step);
    setRows((current) => [...current, row]);
    setOpenStepKey(row.key);
  };

  const saveEdit = async (): Promise<void> => {
    if (rows.length === 0) return;
    const steps = rows.map((row) => row.step);
    const about = editAbout.trim();
    const candidate = {
      id: macro.id,
      name: macro.name,
      createdBy: macro.createdBy,
      devices: macro.devices,
      steps,
      ...(about === "" ? {} : { about }),
    };
    const problem = macroSchemaProblem(candidate);
    if (problem !== undefined) {
      onNotice({ ok: false, text: problem });
      return;
    }
    setSavingEdit(true);
    const changedAbout = about !== (macro.about ?? "");
    const input: UpdateMacroInput = {
      id: macro.id,
      steps,
      ...(changedAbout ? { about: about === "" ? undefined : about } : {}),
    };
    const ok = await macros.update(input);
    setSavingEdit(false);
    if (ok) {
      setEditing(false);
      setProblems({});
      setHighlight(undefined);
      onNotice({ ok: true, text: `Saved changes to ${macro.name}.` });
    }
  };

  const deleteMacro = async (): Promise<void> => {
    if (await macros.remove(macro.id)) {
      onDeleted(macro);
    }
  };

  const exportMacro = async (): Promise<void> => {
    onNotice(undefined);
    const outcome = await macros.exportOne(macro.id);
    if (outcome.message !== "") onNotice({ ok: outcome.ok, text: outcome.message });
  };

  const addSlotEntry = macro.devices.find((item) => item.id === addSlot) ?? macro.devices[0];
  const allowedKinds = addSlotEntry === undefined ? [] : allowedStepKinds(addSlotEntry.kind);
  const addKindValue = allowedKinds.find((item) => item === addKind) ?? allowedKinds[0];
  const hasProblem = Object.keys(problems).length > 0;
  const multi = macro.devices.length > 1;
  const macroMenu: readonly MenuAction[] = [
    { label: "Export", icon: "external", onClick: () => void exportMacro() },
    {
      label: "Delete",
      icon: "x",
      danger: true,
      onClick: () => {
        setConfirmDelete(true);
        setRenaming(false);
      },
    },
  ];

  return (
    <section className="mac-detail" aria-label={macro.name}>
      <div className="mac-detail-top">
        <button type="button" className="btn xs ghost" aria-label="Back to macros" onClick={onBack}>
          <Icon name="back" size="xs" />
          Back
        </button>
        <div className="mac-actions">
          {!editing && (
            <button type="button" className="btn xs" onClick={() => startEditing()}>
              Edit
            </button>
          )}
          <MoreMenu label="Macro menu" items={macroMenu} />
        </div>
      </div>

      {renaming ? (
        <div className="mac-rename-form">
          <input
            className="input"
            type="text"
            value={renameValue}
            maxLength={100}
            aria-label="New macro name"
            disabled={savingRename}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void saveRename();
              }
              if (event.key === "Escape") setRenaming(false);
            }}
          />
          <div className="mac-actions">
            <button
              type="button"
              className="btn xs active"
              disabled={savingRename || renameValue.trim() === ""}
              onClick={() => void saveRename()}
            >
              Save name
            </button>
            <button type="button" className="btn xs" disabled={savingRename} onClick={() => setRenaming(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="mac-name-button"
          title="Click to rename"
          aria-label={`Rename ${macro.name}`}
          onClick={startRename}
        >
          {macro.name}
        </button>
      )}

      {editing ? (
        <label className="mac-field">
          <span>Description (optional)</span>
          <textarea
            className="input mac-textarea"
            rows={2}
            maxLength={300}
            placeholder="What this macro is for"
            value={editAbout}
            disabled={savingEdit}
            onChange={(event) => setEditAbout(event.target.value)}
          />
        </label>
      ) : (
        macro.about !== undefined && <p className="mac-detail-desc">{macro.about}</p>
      )}

      {!editing && (
        <div className="mac-detail-run">
          <button
            type="button"
            className="btn sm primary"
            disabled={run?.state === "running" || pending !== undefined}
            onClick={() => onRun(macro)}
          >
            <Icon name="play" size="sm" />
            Run
          </button>
          {prompt !== undefined && prompt.macroId === macro.id && (
            <RunPromptCard
              macro={macro}
              prompt={prompt}
              onSelection={onSelection}
              onParam={onParam}
              onSubmit={onSubmitPrompt}
              onCancel={onCancelPrompt}
            />
          )}
          <RunControls macro={macro} run={run} pending={pending} onStop={onStop} onOpenStep={onOpenStep} />
        </div>
      )}

      {confirmDelete && (
        <div className="mac-confirm">
          <p>Delete {macro.name}? This cannot be undone.</p>
          <div className="mac-actions">
            <button type="button" className="btn xs" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="btn xs danger" onClick={() => void deleteMacro()}>
              Delete macro
            </button>
          </div>
        </div>
      )}

      {editing ? (
        <section className="mac-edit" aria-label="Edit steps">
          <div className="mac-section-head">
            <span className="mac-section-title">Steps</span>
            <span className="small muted">{macroStepCountText(rows.length)}</span>
          </div>
          {rows.length === 0 ? (
            <p className="mac-empty-line">No steps yet. Add one below.</p>
          ) : (
            <ol className="mac-edit-steps">
              {rows.map((row, index) => {
                const slot = slotForStep(macro.devices, row.step);
                const kind = slot?.kind ?? "phone";
                const open = openStepKey === row.key;
                return (
                  <li
                    key={row.key}
                    id={`mac-edit-step-${index}`}
                    className={`mac-edit-step${open ? " is-open" : ""}${highlight === index ? " is-focus" : ""}`}
                  >
                    <div className="mac-edit-row">
                      <button
                        type="button"
                        className="mac-edit-row-open"
                        aria-expanded={open}
                        onClick={() => setOpenStepKey((current) => (current === row.key ? undefined : row.key))}
                      >
                        <span className="mac-step-num">{index + 1}</span>
                        <StepIconFor devices={macro.devices} step={row.step} />
                        <span className="mac-edit-row-text">
                          <InstructionText text={stepTextFor(macro.devices, row.step)} />
                        </span>
                      </button>
                      <div className="mac-edit-actions">
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Move step ${index + 1} up`}
                          title="Move up"
                          disabled={index === 0 || savingEdit}
                          onClick={() => moveRow(index, -1)}
                        >
                          <Icon name="arrow-up" size="xs" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Move step ${index + 1} down`}
                          title="Move down"
                          disabled={index === rows.length - 1 || savingEdit}
                          onClick={() => moveRow(index, 1)}
                        >
                          <Icon name="arrow-down" size="xs" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Delete step ${index + 1}`}
                          title="Delete step"
                          disabled={savingEdit}
                          onClick={() => removeRow(index)}
                        >
                          <Icon name="x" size="xs" />
                        </button>
                      </div>
                    </div>
                    {open && (
                      <StepFields
                        step={row.step}
                        devices={macro.devices}
                        deviceKind={kind}
                        onChange={(next) => changeRow(row.key, next)}
                        onProblem={(problem) => problemForRow(row.key, problem)}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <div className="mac-add-step">
            <div className="mac-field-grid">
              <label className="mac-field">
                <span>Device</span>
                <select
                  className="input"
                  value={addSlot}
                  disabled={savingEdit}
                  onChange={(event) => setAddSlot(event.target.value)}
                >
                  {macro.devices.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.id} · {MACRO_KIND_LABELS[slot.kind]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mac-field">
                <span>Step kind</span>
                <select
                  className="input"
                  value={addKindValue ?? ""}
                  disabled={savingEdit || allowedKinds.length === 0}
                  onChange={(event) => setAddKind(event.target.value)}
                >
                  {allowedKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {STEP_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              className="btn sm"
              disabled={savingEdit || rows.length >= 200 || addSlotEntry === undefined || addKindValue === undefined}
              onClick={addRow}
            >
              Add step
            </button>
          </div>
          {hasProblem && (
            <p className="mac-field-problem" role="alert">
              Fix the steps marked below before saving.
            </p>
          )}
          <div className="mac-actions mac-edit-save">
            <button
              type="button"
              className="btn sm primary"
              disabled={savingEdit || rows.length === 0 || hasProblem}
              onClick={() => void saveEdit()}
            >
              {savingEdit ? "Saving" : "Save changes"}
            </button>
            <button type="button" className="btn sm" disabled={savingEdit} onClick={stopEditing}>
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <section className="mac-steps-view" aria-label="Steps">
          <div className="mac-section-head">
            <span className="mac-section-title">Steps</span>
            <span className="small muted">{macroStepCountText(macro.steps.length)}</span>
          </div>
          <ol className="mac-reading-steps">
            {macro.steps.map((step, index) => (
              <li
                key={`${index}-${step.kind}`}
                id={`mac-step-${index}`}
                className={`mac-step-item${highlight === index ? " is-focus" : ""}`}
              >
                <span className="mac-step-num">{index + 1}</span>
                {multi && <StepIconFor devices={macro.devices} step={step} />}
                <span className="mac-step-instruction">
                  <InstructionText text={stepTextFor(macro.devices, step)} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <ScheduleSection
        macro={macro}
        schedules={schedules}
        devices={devices}
        looks={looks}
        savedSessions={savedSessions}
        nameFor={nameFor}
      />
    </section>
  );
}

export function MacrosSidebar({
  macros,
  devices,
  looks,
  sessions,
  selectedTarget,
  selectedDeviceKey,
  selectedDisplay,
  recording,
  runRequest,
  onRunRequestHandled,
  onClose,
}: {
  readonly macros: MacrosView;
  readonly devices: readonly Device[];
  readonly looks?: Readonly<Record<string, DeviceLook>> | undefined;
  readonly sessions: readonly SessionRailItem[];
  readonly selectedTarget: MacroPanelTarget | undefined;
  readonly selectedDeviceKey: string | undefined;
  readonly selectedDisplay: string | undefined;
  readonly recording: MacroRecordingView;
  readonly runRequest?: { readonly nonce: number; readonly macroId: string } | undefined;
  readonly onRunRequestHandled?: ((nonce: number) => void) | undefined;
  readonly onClose: () => void;
}) {
  const schedules = useSchedules();
  const [selectedMacroId, setSelectedMacroId] = useState<string>();
  const [detailNonce, setDetailNonce] = useState(0);
  const [focusStepIndex, setFocusStepIndex] = useState<number>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [savedSessions, setSavedSessions] = useState<readonly string[]>([]);
  const [lastDraft, setLastDraft] = useState<MacroDraft>();
  const [lastBusy, setLastBusy] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftAbout, setDraftAbout] = useState("");
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const [savingDraft, setSavingDraft] = useState(false);
  const [runs, setRuns] = useState<readonly MacroRunProgress[]>([]);
  const [visibleRunIds, setVisibleRunIds] = useState<ReadonlySet<string>>(new Set());
  const [pendingRuns, setPendingRuns] = useState<readonly PendingRun[]>([]);
  const [runPrompt, setRunPrompt] = useState<RunPrompt>();
  const handledRunRequest = useRef(0);

  useEffect(() => {
    let active = true;
    void window.ghosthands.macroRuns().then(
      (list) => {
        if (!active) return;
        setRuns(list);
        setVisibleRunIds(new Set(list.filter((run) => run.state === "running").map((run) => run.runId)));
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onMacroProgress((run) => {
      if (!active) return;
      setRuns((current) => {
        const index = current.findIndex((item) => item.runId === run.runId);
        if (index < 0) return [run, ...current];
        const next = [...current];
        next[index] = run;
        return next;
      });
      setVisibleRunIds((current) => {
        if (current.has(run.runId)) return current;
        const next = new Set(current);
        next.add(run.runId);
        return next;
      });
      setPendingRuns((current) =>
        current.some((item) => item.runId === run.runId)
          ? current.filter((item) => item.runId !== run.runId)
          : current,
      );
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void window.ghosthands.browserSessions().then(
      (result) => {
        if (active) setSavedSessions(result.sessions.map((session) => session.name));
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  const selectedMacro = macros.macros.find((macro) => macro.id === selectedMacroId);
  const draft: MacroDraft | undefined =
    lastDraft ?? (recording.state.recording ? undefined : recording.state.draft);
  const draftSource: "last" | "record" | undefined =
    lastDraft !== undefined
      ? "last"
      : recording.state.recording
        ? undefined
        : recording.state.draft !== undefined
          ? "record"
          : undefined;

  const nameForSerial = (serial: string): string => {
    const device = devices.find((item) => item.serial === serial);
    return device === undefined ? serial : deviceLabel(device, looks);
  };
  const nameForDeviceKey = (key: string): string => {
    const device = devices.find((item) => item.serial === key);
    if (device !== undefined) return deviceLabel(device, looks);
    const session = sessions.find((item) => item.deviceKey === key);
    return session?.name ?? key;
  };

  const openMacro = (macroId: string): void => {
    setSelectedMacroId(macroId);
    setFocusStepIndex(undefined);
    setDetailNonce((value) => value + 1);
    setStatus(undefined);
    setRunPrompt(undefined);
  };

  const backToList = (): void => {
    setSelectedMacroId(undefined);
    setFocusStepIndex(undefined);
    setRunPrompt(undefined);
    setStatus(undefined);
  };

  const startRecording = async (): Promise<void> => {
    setLastDraft(undefined);
    setDraftName("");
    setDraftAbout("");
    setUnticked(new Set());
    setStatus(undefined);
    setRunPrompt(undefined);
    await recording.start();
  };

  const stopRecording = async (): Promise<void> => {
    setUnticked(new Set());
    setStatus(undefined);
    await recording.stop();
  };

  const discardDraft = async (): Promise<void> => {
    setSavingDraft(true);
    if (draftSource === "record") await recording.discard();
    setLastDraft(undefined);
    setDraftName("");
    setDraftAbout("");
    setUnticked(new Set());
    setSavingDraft(false);
    setStatus(undefined);
  };

  const saveDraft = async (): Promise<void> => {
    if (draft === undefined) return;
    const name = draftName.trim();
    const steps = keptDraftSteps(draft.steps, unticked);
    if (name === "" || steps.length === 0) return;
    setSavingDraft(true);
    const draftDevices = draft.devices.length > 0 ? draft.devices : DEFAULT_MACRO_DEVICES;
    const saved = await macros.saveNew(name, steps, draftAbout.trim() === "" ? undefined : draftAbout.trim(), draftDevices);
    if (saved) {
      if (draftSource === "record") await recording.discard();
      setLastDraft(undefined);
      setDraftName("");
      setDraftAbout("");
      setUnticked(new Set());
      setStatus({ ok: true, text: `Saved ${name}.` });
    }
    setSavingDraft(false);
  };

  const useLastSteps = async (): Promise<void> => {
    if (selectedDeviceKey === undefined) {
      setStatus({ ok: false, text: "Select a panel on the canvas first, then use the last steps." });
      return;
    }
    setLastBusy(true);
    setStatus(undefined);
    setUnticked(new Set());
    setDraftName("");
    setDraftAbout("");
    try {
      const next = await window.ghosthands.lastMacroSteps(selectedDeviceKey);
      setLastDraft(next);
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) });
    } finally {
      setLastBusy(false);
    }
  };

  const refreshSavedSessions = async (): Promise<readonly string[]> => {
    try {
      const result = await window.ghosthands.browserSessions();
      const names = result.sessions.map((session) => session.name);
      setSavedSessions(names);
      return names;
    } catch {
      return savedSessions;
    }
  };

  const startRun = async (
    macro: Macro,
    plan: MacroRunPlan,
    selections: Readonly<Record<string, string>>,
    params: Readonly<Record<string, string>>,
  ): Promise<void> => {
    const resolved = resolveRunChoices(plan, selections);
    if (!resolved.ok) {
      setStatus({ ok: false, text: resolved.error });
      return;
    }
    if (missingBlanks(plan.blanks, params).length > 0) {
      setStatus({ ok: false, text: "Fill in the blanks before running." });
      return;
    }
    try {
      const outcome = await window.ghosthands.startMacro({
        macroId: macro.id,
        devices: resolved.devices,
        ...(plan.blanks.length === 0 ? {} : { params }),
      });
      if (!outcome.ok) {
        setStatus({ ok: false, text: outcome.error });
        return;
      }
      setPendingRuns((current) => [...current, { runId: outcome.runId, macroId: macro.id, macroName: macro.name }]);
      setRunPrompt(undefined);
      setStatus(undefined);
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) });
    }
  };

  const requestRun = async (macro: Macro): Promise<void> => {
    setStatus(undefined);
    const names = await refreshSavedSessions();
    const context = buildContext(
      selectedTarget,
      selectedDeviceKey,
      selectedDisplay,
      devices,
      looks,
      sessions,
      names,
    );
    const plan = planMacroRun(macro, context, (reference) => findMacro(macros.macros, reference));
    if (plan.problem !== undefined) {
      setRunPrompt(undefined);
      setStatus({ ok: false, text: plan.problem });
      return;
    }
    if (!plan.needsPrompt) {
      await startRun(macro, plan, {}, {});
      return;
    }
    const selections: Record<string, string> = {};
    for (const slotPlan of plan.slots) {
      if (!slotPlan.needsChoice) continue;
      const first = slotPlan.candidates[0];
      if (first !== undefined) selections[slotPlan.slot.id] = first.device;
    }
    const params: Record<string, string> = {};
    for (const blank of plan.blanks) params[blank] = "";
    setRunPrompt({ macroId: macro.id, plan, selections, params });
  };

  const requestRunRef = useRef(requestRun);
  useEffect(() => {
    requestRunRef.current = requestRun;
  });
  useEffect(() => {
    if (runRequest === undefined || handledRunRequest.current === runRequest.nonce) return;
    const macro = macros.macros.find((item) => item.id === runRequest.macroId);
    if (macro === undefined) return;
    const request = runRequest;
    const timer = window.setTimeout(() => {
      if (handledRunRequest.current === request.nonce) return;
      handledRunRequest.current = request.nonce;
      onRunRequestHandled?.(request.nonce);
      if (recording.state.recording) {
        setStatus({ ok: false, text: "Stop recording before running a macro." });
        return;
      }
      if (draft !== undefined) {
        setStatus({ ok: false, text: "Save or discard the draft before running a macro." });
        return;
      }
      setSelectedMacroId(undefined);
      setFocusStepIndex(undefined);
      setDetailNonce((value) => value + 1);
      setRunPrompt(undefined);
      setStatus(undefined);
      void requestRunRef.current(macro);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [runRequest, macros.macros, onRunRequestHandled, recording.state.recording, draft]);

  const submitPrompt = async (): Promise<void> => {
    if (runPrompt === undefined) return;
    const macro = macros.macros.find((item) => item.id === runPrompt.macroId);
    if (macro === undefined) {
      setRunPrompt(undefined);
      return;
    }
    await startRun(macro, runPrompt.plan, runPrompt.selections, runPrompt.params);
  };

  const setPromptSelection = (slotId: string, device: string): void => {
    setRunPrompt((current) =>
      current === undefined ? current : { ...current, selections: { ...current.selections, [slotId]: device } },
    );
  };

  const setPromptParam = (name: string, value: string): void => {
    setRunPrompt((current) =>
      current === undefined ? current : { ...current, params: { ...current.params, [name]: value } },
    );
  };

  const stopRun = async (runId: string): Promise<void> => {
    try {
      await window.ghosthands.stopMacro(runId);
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) });
    }
  };

  const openFailedStep = (macro: Macro, run: MacroRunProgress): void => {
    const index = failedStepIndex(run, macro);
    if (index === undefined) return;
    setSelectedMacroId(macro.id);
    setFocusStepIndex(index);
    setDetailNonce((value) => value + 1);
    setRunPrompt(undefined);
    setStatus(undefined);
  };

  const importMacro = async (): Promise<void> => {
    setStatus(undefined);
    const outcome = await macros.importNew();
    if (outcome.message !== "") setStatus({ ok: outcome.ok, text: outcome.message });
  };

  const filtered = filterMacros(macros.macros, query);
  const groups = groupMacros(filtered, selectedTarget);
  const showSearch = macros.macros.length > 8;
  const targetHeading = selectedTarget === undefined ? "For this device" : `For ${selectedTarget.name}`;

  const runFor = (macroId: string): MacroRunProgress | undefined =>
    runs.find((run) => run.macroId === macroId && (visibleRunIds.has(run.runId) || run.state === "running"));
  const pendingFor = (macroId: string): PendingRun | undefined =>
    pendingRuns.find((item) => item.macroId === macroId && !runs.some((run) => run.runId === item.runId));
  const promptFor = (macroId: string): RunPrompt | undefined =>
    runPrompt?.macroId === macroId ? runPrompt : undefined;

  const renderRunControls = (macro: Macro) => (
    <RunControls
      macro={macro}
      run={runFor(macro.id)}
      pending={pendingFor(macro.id)}
      onStop={(runId) => void stopRun(runId)}
      onOpenStep={openFailedStep}
    />
  );

  const renderPrompt = (macro: Macro, prompt: RunPrompt) => (
    <RunPromptCard
      macro={macro}
      prompt={prompt}
      onSelection={setPromptSelection}
      onParam={setPromptParam}
      onSubmit={() => void submitPrompt()}
      onCancel={() => setRunPrompt(undefined)}
    />
  );

  const renderRow = (macro: Macro) => {
    const run = runFor(macro.id);
    const pending = pendingFor(macro.id);
    const prompt = promptFor(macro.id);
    const active = run?.state === "running" || pending !== undefined;
    const kinds = macroDeviceKinds(macro);
    return (
      <li key={macro.id} className={active ? "mac-row" : "mac-row has-run"}>
        <div className="mac-row-top">
          <button type="button" className="mac-row-open" onClick={() => openMacro(macro.id)}>
            <span className="mac-row-icons" aria-label={kinds.map((kind) => MACRO_KIND_LABELS[kind]).join(", ")}>
              {kinds.map((kind) => (
                <Icon key={kind} name={macroKindIcon(kind)} size="sm" />
              ))}
            </span>
            <span className="mac-row-copy">
              <span className="mac-row-name">{macro.name}</span>
              <span className="mac-row-sub">{macroQuietLine(macro)}</span>
            </span>
          </button>
          {!active && (
            <button
              type="button"
              className="btn xs mac-run-btn"
              onClick={() => void requestRun(macro)}
            >
              <Icon name="play" size="xs" />
              Run
            </button>
          )}
        </div>
        {renderRunControls(macro)}
        {prompt !== undefined && renderPrompt(macro, prompt)}
      </li>
    );
  };

  const detail = selectedMacro === undefined ? undefined : (
    <MacroDetail
      key={`${selectedMacro.id}-${detailNonce}`}
      macro={selectedMacro}
      macros={macros}
      schedules={schedules}
      devices={devices}
      looks={looks}
      savedSessions={savedSessions}
      nameFor={nameForSerial}
      focusStepIndex={focusStepIndex}
      onBack={backToList}
      onNotice={setStatus}
      onDeleted={(macro) => {
        setSelectedMacroId(undefined);
        setStatus({ ok: true, text: `Deleted ${macro.name}.` });
      }}
      run={runFor(selectedMacro.id)}
      pending={pendingFor(selectedMacro.id)}
      prompt={promptFor(selectedMacro.id)}
      onRun={(macro) => void requestRun(macro)}
      onStop={(runId) => void stopRun(runId)}
      onOpenStep={openFailedStep}
      onSelection={setPromptSelection}
      onParam={setPromptParam}
      onSubmitPrompt={() => void submitPrompt()}
      onCancelPrompt={() => setRunPrompt(undefined)}
    />
  );

  const menu = (
    <MoreMenu
      label="Macros menu"
      items={[{ label: "Import macro", icon: "copy", onClick: () => void importMacro() }]}
    />
  );

  return (
    <ToolSidebar
      title="Macros"
      note="Steps that run without AI."
      closeLabel="Close macros"
      onClose={onClose}
      menu={menu}
    >
      {status !== undefined && (
        <p className={status.ok ? "mac-status ok" : "mac-status fail"} role={status.ok ? "status" : "alert"}>
          {status.text}
        </p>
      )}
      {macros.error !== undefined && (
        <p className="mac-status fail" role="alert">
          {macros.error}
        </p>
      )}
      {recording.error !== undefined && (
        <p className="mac-status fail" role="alert">
          {recording.error}
        </p>
      )}

      {recording.state.recording ? (
        <RecordingView recording={recording} onStop={() => void stopRecording()} />
      ) : draft !== undefined && draftSource !== undefined ? (
        <DraftView
          draft={draft}
          source={draftSource}
          targetName={selectedTarget?.name ?? "this device"}
          name={draftName}
          about={draftAbout}
          unticked={unticked}
          saving={savingDraft}
          onName={setDraftName}
          onAbout={setDraftAbout}
          onToggle={(index) => setUnticked((current) => toggleUnticked(current, index))}
          onSave={() => void saveDraft()}
          onDiscard={() => void discardDraft()}
        />
      ) : detail !== undefined ? (
        detail
      ) : (
        <>
          <div className="mac-top-actions">
            <button
              type="button"
              className="btn sm primary"
              disabled={recording.busy}
              title="Record steps on the panels of any device."
              onClick={() => void startRecording()}
            >
              Record
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={lastBusy || selectedDeviceKey === undefined}
              title={
                selectedDeviceKey === undefined
                  ? "Select a panel on the canvas first."
                  : `Use the last steps on ${nameForDeviceKey(selectedDeviceKey)}.`
              }
              onClick={() => void useLastSteps()}
            >
              {lastBusy ? "Reading" : "Use the last steps"}
            </button>
          </div>
          {showSearch && (
            <label className="mac-search">
              <Icon name="search" size="sm" />
              <input
                className="input"
                type="search"
                placeholder="Search macros"
                aria-label="Search macros"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )}
          {macros.macros.length === 0 ? (
            <div className="mac-empty-card">
              <span className="mac-empty-icon" aria-hidden="true">
                <Icon name="macro" size="sm" />
              </span>
              <p>No macros yet. Press Record and use a device, or use the last steps.</p>
            </div>
          ) : filtered.length === 0 ? (
            <p className="mac-empty-line">
              No macros match {query.trim() === "" ? "this search" : `"${query.trim()}"`}. Try another name.
            </p>
          ) : (
            <>
              {groups.forTarget.length > 0 && (
                <section className="mac-group" aria-label={targetHeading}>
                  <h3 className="mac-group-title">{targetHeading}</h3>
                  <ul className="mac-list">{groups.forTarget.map(renderRow)}</ul>
                </section>
              )}
              {groups.other.length > 0 && (
                <section className="mac-group" aria-label="Other macros">
                  <h3 className="mac-group-title">Other macros</h3>
                  <ul className="mac-list">{groups.other.map(renderRow)}</ul>
                </section>
              )}
            </>
          )}
        </>
      )}
    </ToolSidebar>
  );
}
