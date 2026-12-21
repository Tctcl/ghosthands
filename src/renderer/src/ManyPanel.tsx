import { HIGH_TEMPERATURE_CELSIUS, LOW_BATTERY_PERCENT, type DeviceHealth } from "../../shared/health.js";
import { MANY_GROUPS, type ManyGroup } from "./many.js";
import type { MacrosView } from "./useMacros";

export function ManyPanel({
  openCount,
  selectedCount,
  allSelected,
  group,
  onGroupChange,
  onSelectAll,
  onClearSelection,
  macros,
  selectedMacroId,
  onSelectMacro,
  bulkRunning,
  bulkMessage,
  onRunBulk,
  broadcasting,
  broadcastMessage,
  onToggleBroadcast,
  health,
}: {
  openCount: number;
  selectedCount: number;
  allSelected: boolean;
  group: ManyGroup;
  onGroupChange: (group: ManyGroup) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  macros: MacrosView;
  selectedMacroId: string;
  onSelectMacro: (id: string) => void;
  bulkRunning: boolean;
  bulkMessage: { readonly ok: boolean; readonly text: string } | undefined;
  onRunBulk: () => void;
  broadcasting: boolean;
  broadcastMessage: string | undefined;
  onToggleBroadcast: () => void;
  health: readonly DeviceHealth[];
}) {
  const warnings = health.filter(
    (item) =>
      (item.battery.temperatureCelsius !== undefined && item.battery.temperatureCelsius >= HIGH_TEMPERATURE_CELSIUS) ||
      (item.battery.level !== undefined && item.battery.level <= LOW_BATTERY_PERCENT),
  );

  return (
    <div className="panel-stack many-panel">
      <header className="panel-head">
        <h2>Many phones</h2>
        <p>Run one action across the screens you select.</p>
      </header>

      <div className="panel-content">
        <div className="card select-card">
          <div className="select-copy">
            <div className="card-title">
              {selectedCount} of {openCount} selected
            </div>
            <div className="hint">Click tiles on the stage to change the selection.</div>
          </div>
          <div className="select-actions">
            <button type="button" className="btn xs" onClick={allSelected ? onClearSelection : onSelectAll}>
              {allSelected ? "None" : "All"}
            </button>
          </div>
        </div>

        <section className="panel-section">
          <div className="section-label">
            <span>Groups</span>
            <span className="label-extra">Filter tiles</span>
          </div>
          <div className="segmented" role="group" aria-label="Phone group">
            {MANY_GROUPS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={group === item.id}
                onClick={() => onGroupChange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        <section className="panel-section">
          <div className="section-label">
            <span>Macro</span>
            <span className="label-extra">Runs on selected</span>
          </div>
          <div className="stack-6">
            <label className="field">
              <span className="small muted">Saved macro</span>
              <select
                className="input"
                value={selectedMacroId}
                disabled={macros.macros.length === 0 || bulkRunning}
                onChange={(event) => onSelectMacro(event.target.value)}
              >
                {macros.macros.length === 0 ? (
                  <option value="">No macros saved</option>
                ) : (
                  macros.macros.map((macro) => (
                    <option key={macro.id} value={macro.id}>
                      {macro.name}
                    </option>
                  ))
                )}
              </select>
            </label>
            <button
              type="button"
              className="btn primary block"
              disabled={selectedCount === 0 || selectedMacroId === "" || bulkRunning}
              onClick={onRunBulk}
            >
              {bulkRunning
                ? "Running"
                : selectedCount === 0
                  ? "Run macro"
                  : `Run on ${selectedCount} phone${selectedCount === 1 ? "" : "s"}`}
            </button>
            {selectedCount === 0 && (
              <p className="hint">Select at least one screen to run a macro.</p>
            )}
            {macros.macros.length === 0 && (
              <p className="hint">No macros yet. Record one from Use mode, or save one from an agent.</p>
            )}
            {bulkMessage !== undefined && (
              <p className={bulkMessage.ok ? "small muted" : "small error-text"} role="status">
                {bulkMessage.text}
              </p>
            )}
          </div>
        </section>

        <section className="panel-section">
          <div className="section-label">
            <span>Broadcast</span>
            <span className="label-extra">Selected screens</span>
          </div>
          <button
            type="button"
            className={broadcasting ? "btn block active" : "btn block"}
            aria-pressed={broadcasting}
            disabled={selectedCount === 0 && !broadcasting}
            onClick={onToggleBroadcast}
          >
            {broadcasting ? "Stop sending input to selected" : "Send input to selected"}
          </button>
          <p className="hint">
            {broadcasting
              ? "Tap, type or press keys on any selected tile; each touch uses its relative position."
              : "Turns on user input to every selected screen at once."}
          </p>
          {broadcasting && broadcastMessage !== undefined && (
            <p className="small error-text" role="status">
              {broadcastMessage}
            </p>
          )}
        </section>

        {warnings.length > 0 && (
          <section className="panel-section">
            <div className="section-label">
              <span>Warnings</span>
              <span className="label-extra">{warnings.length}</span>
            </div>
            <ul className="permission-list">
              {warnings.map((item) => (
                <li key={item.serial} className="small">
                  <span className="dot warn" /> {item.serial}
                  {item.battery.level !== undefined ? ` · ${item.battery.level}%` : ""}
                  {item.battery.temperatureCelsius !== undefined ? ` · ${item.battery.temperatureCelsius.toFixed(1)} °C` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="panel-foot">
          <p className="hint foot-note">
            Battery and temperature refresh every 5 seconds. Amber marks 40 °C or warmer, or battery at 20% or less. Each
            tile has its own Stop button.
          </p>
        </div>
      </div>
    </div>
  );
}
