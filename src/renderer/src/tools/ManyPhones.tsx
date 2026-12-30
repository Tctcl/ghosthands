import { useState } from "react";
import { HIGH_TEMPERATURE_CELSIUS, LOW_BATTERY_PERCENT } from "../../../shared/health.js";
import { PHONE_GROUPS, bulkMacroMessage, type PhoneGroup, type PhoneScreen } from "../canvas/many";
import { useHealth } from "../useHealth";
import type { MacrosView } from "../useMacros";
import { ToolSidebar } from "./ToolSidebar";

/** Runs one thing on several phones: a macro, or everything the user does on one of them. */
export function ManyPhones({
  picked,
  screenCount,
  missingPhones,
  onShowAll,
  onPickGroup,
  onPickNone,
  macros,
  onOpenMacros,
  broadcasting,
  onBroadcastChange,
  broadcastMessage,
  nameFor,
  onClose,
}: {
  readonly picked: readonly PhoneScreen[];
  readonly screenCount: number;
  /** Ready phones whose screen isn't on the canvas yet. */
  readonly missingPhones: number;
  readonly onShowAll: () => void;
  readonly onPickGroup: (group: PhoneGroup) => void;
  readonly onPickNone: () => void;
  readonly macros: MacrosView;
  readonly onOpenMacros: () => void;
  readonly broadcasting: boolean;
  readonly onBroadcastChange: (on: boolean) => void;
  readonly broadcastMessage: string | undefined;
  readonly nameFor: (serial: string) => string;
  readonly onClose: () => void;
}) {
  const { health } = useHealth();
  const [macroId, setMacroId] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const macro = macros.macros.find((item) => item.id === macroId) ?? macros.macros[0];
  const phones = `${picked.length} screen${picked.length === 1 ? "" : "s"}`;
  const warnings = health.filter(
    ({ serial, battery }) =>
      picked.some((screen) => screen.serial === serial) &&
      ((battery.temperatureCelsius !== undefined && battery.temperatureCelsius >= HIGH_TEMPERATURE_CELSIUS) ||
        (battery.level !== undefined && battery.level <= LOW_BATTERY_PERCENT)),
  );

  const run = async (): Promise<void> => {
    if (macro === undefined || picked.length === 0) return;
    setRunning(true);
    setMessage(undefined);
    try {
      const targets = picked.map(({ serial, display }) => ({ serial, display }));
      setMessage(bulkMacroMessage(macro.name, await macros.runMany(targets, macro.id), nameFor));
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <ToolSidebar title="Many phones" note="Do one thing on every screen you tick." closeLabel="Close many phones" onClose={onClose}>
      <section className="panel-section">
        <div className="tool-row">
          <strong>
            {picked.length} of {screenCount} ticked
          </strong>
          <button type="button" className="btn xs" disabled={picked.length === 0} title={picked.length === 0 ? "No screens are ticked yet." : undefined} onClick={onPickNone}>
            Untick all
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Tick screens by connection">
          {PHONE_GROUPS.map((group) => (
            <button key={group.id} type="button" disabled={screenCount === 0} title={screenCount === 0 ? "Open a phone screen first." : undefined} onClick={() => onPickGroup(group.id)}>
              {group.label}
            </button>
          ))}
        </div>
        {missingPhones > 0 && (
          <button type="button" className="btn sm" data-usage="screen-start" onClick={onShowAll}>
            Show {missingPhones} more phone{missingPhones === 1 ? "" : "s"}
          </button>
        )}
      </section>

      <section className="panel-section">
        <div className="section-label">
          <span>Use them together</span>
        </div>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Send my input to all ticked</span>
            <span className="switch-sub">
              {picked.length === 0
                ? "Tick at least one screen first."
                : broadcasting
                  ? `On. What you tap or type on one goes to ${phones}.`
                  : "Tap, scroll or type on one, and the others follow."}
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={broadcasting}
            disabled={picked.length === 0}
            title={picked.length === 0 ? "Tick at least one screen first." : undefined}
            onChange={(event) => onBroadcastChange(event.target.checked)}
          />
          <span className="switch" />
        </label>
        {broadcasting && broadcastMessage !== undefined && (
          <p className="small error-text" role="status">
            {broadcastMessage}
          </p>
        )}
      </section>

      <section className="panel-section">
        <div className="section-label">
          <span>Run a macro</span>
        </div>
        {macro === undefined ? (
          <div className="panel-section">
            <p className="small muted">No macros yet. Record one in the Macros panel.</p>
            <button type="button" className="btn xs" onClick={onOpenMacros}>
              Open Macros
            </button>
          </div>
        ) : (
          <>
            <select
              className="input"
              aria-label="Macro"
              value={macro.id}
              disabled={running}
              onChange={(event) => setMacroId(event.target.value)}
            >
              {macros.macros.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn sm primary"
              data-usage="macro-run"
              disabled={picked.length === 0 || running}
              title={picked.length === 0 ? "Tick at least one screen first." : undefined}
              onClick={() => void run()}
            >
              {running ? "Running" : `Run on ${phones}`}
            </button>
          </>
        )}
        {message !== undefined && (
          <p className={message.ok ? "small muted" : "small error-text"} role="status">
            {message.text}
          </p>
        )}
      </section>

      {warnings.length > 0 && (
        <section className="panel-section">
          <div className="section-label">
            <span>Warm or low on battery</span>
          </div>
          <ul className="tool-warnings small">
            {warnings.map(({ serial, battery }) => (
              <li key={serial}>
                <span className="dot warn" /> {nameFor(serial)}
                {battery.level === undefined ? "" : `, ${battery.level}%`}
                {battery.temperatureCelsius === undefined ? "" : `, ${battery.temperatureCelsius.toFixed(1)} °C`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </ToolSidebar>
  );
}
