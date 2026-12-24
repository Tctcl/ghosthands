import { useState, type FormEvent } from "react";
import type { SettingsUpdateResult } from "../../../shared/api.js";
import type { Macro } from "../../../shared/macros.js";
import type { AppSettings } from "../../../shared/settings.js";
import {
  MAX_CUSTOM_SHORTCUTS,
  SHORTCUT_ACTIONS,
  bindingFor,
  bindingText,
  changeBinding,
  shortcutOwner,
  type CustomShortcut,
  type CustomShortcutRun,
  type ShortcutActionId,
  type ShortcutBinding,
  type ShortcutSettings,
} from "../../../shared/shortcuts.js";
import { Icon } from "../Icons";
import { KeyRecorder } from "./KeyRecorder";

type RunKind = CustomShortcutRun["kind"];

const KIND_LABELS: Readonly<Record<RunKind, string>> = {
  macro: "Run a macro",
  text: "Type a text",
  ask: "Ask the agent",
};

/** The row a new binding belongs to. "new" is the shortcut being added. */
type Row = { readonly action: ShortcutActionId } | { readonly custom: string } | "new";

interface Clash {
  readonly row: Row;
  readonly binding: ShortcutBinding;
  readonly ownerText: string;
}

function describeRun(run: CustomShortcutRun, macros: readonly Macro[]): string {
  if (run.kind === "macro") {
    const macro = macros.find((item) => item.id === run.macroId);
    return macro === undefined ? "Run a macro that was deleted" : `Run ${macro.name}`;
  }
  const text = run.text.length > 60 ? `${run.text.slice(0, 59)}…` : run.text;
  return run.kind === "text" ? `Type "${text}"` : `Ask the agent: ${text}`;
}

/** Takes the keys away from whatever has them. */
function withoutKeys(settings: ShortcutSettings, binding: ShortcutBinding): ShortcutSettings {
  const owner = shortcutOwner(settings, binding);
  if (owner === undefined) return settings;
  if (owner.kind === "action") return changeBinding(settings, owner.id, null);
  return { ...settings, custom: settings.custom.filter((item) => item.id !== owner.shortcut.id) };
}

function sameRow(a: Row, b: Row): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function ShortcutsSettings({
  appSettings,
  macros,
  onSaveSettings,
}: {
  readonly appSettings: AppSettings;
  readonly macros: readonly Macro[];
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const settings = appSettings.shortcuts;
  const [problem, setProblem] = useState<{ readonly row: Row; readonly text: string }>();
  const [clash, setClash] = useState<Clash>();
  const [newKind, setNewKind] = useState<RunKind>("macro");
  const [newMacroId, setNewMacroId] = useState("");
  const [newText, setNewText] = useState("");
  const [newKeys, setNewKeys] = useState<ShortcutBinding | null>(null);

  const save = async (next: ShortcutSettings, row: Row): Promise<boolean> => {
    const result = await onSaveSettings({ ...appSettings, shortcuts: next });
    setProblem(result.ok ? undefined : { row, text: result.error });
    return result.ok;
  };

  const apply = (row: Row, binding: ShortcutBinding, from: ShortcutSettings): void => {
    if (row === "new") {
      setNewKeys(binding);
      if (from !== settings) void save(from, row);
      return;
    }
    const next =
      "action" in row
        ? changeBinding(from, row.action, binding)
        : { ...from, custom: from.custom.map((item) => (item.id === row.custom ? { ...item, keys: binding } : item)) };
    void save(next, row);
  };

  const record = (row: Row, binding: ShortcutBinding): void => {
    setClash(undefined);
    const owner = shortcutOwner(settings, binding);
    const own =
      owner !== undefined &&
      row !== "new" &&
      (owner.kind === "action" ? "action" in row && row.action === owner.id : "custom" in row && row.custom === owner.shortcut.id);
    if (owner === undefined || own) {
      apply(row, binding, settings);
      return;
    }
    if (owner.kind === "action" && owner.id === "pause") {
      setProblem({ row, text: "These keys pause agents, which always needs keys. Give Pause other keys first." });
      return;
    }
    const ownerText =
      owner.kind === "action"
        ? (SHORTCUT_ACTIONS.find((action) => action.id === owner.id)?.label ?? owner.id)
        : describeRun(owner.shortcut.run, macros);
    setClash({ row, binding, ownerText });
  };

  const recorderProps = (row: Row) => ({
    onRecord: (binding: ShortcutBinding) => record(row, binding),
    onProblem: (text: string | undefined) => {
      setClash(undefined);
      setProblem(text === undefined ? undefined : { row, text });
    },
  });

  const rowNote = (row: Row) => {
    if (clash !== undefined && sameRow(clash.row, row)) {
      return (
        <p className="shortcut-note" role="alert">
          {bindingText(clash.binding)} is used for: {clash.ownerText}.
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setClash(undefined);
              apply(row, clash.binding, withoutKeys(settings, clash.binding));
            }}
          >
            Use it here instead
          </button>
          <button type="button" className="btn sm" onClick={() => setClash(undefined)}>
            Keep it there
          </button>
        </p>
      );
    }
    if (problem !== undefined && sameRow(problem.row, row)) {
      return (
        <p className="shortcut-note is-error" role="alert">
          {problem.text}
        </p>
      );
    }
    return null;
  };

  const macroId = macros.some((macro) => macro.id === newMacroId) ? newMacroId : (macros[0]?.id ?? "");
  const canAdd =
    newKeys !== null &&
    settings.custom.length < MAX_CUSTOM_SHORTCUTS &&
    (newKind === "macro" ? macroId !== "" : newText.trim() !== "");

  const add = (event: FormEvent): void => {
    event.preventDefault();
    if (!canAdd || newKeys === null) return;
    const run: CustomShortcutRun = newKind === "macro" ? { kind: "macro", macroId } : { kind: newKind, text: newText.trim() };
    const shortcut: CustomShortcut = { id: crypto.randomUUID(), keys: newKeys, run };
    void save({ ...settings, custom: [...settings.custom, shortcut] }, "new").then((ok) => {
      if (!ok) return;
      setNewKeys(null);
      setNewText("");
    });
  };

  const actionRows = (group: "app" | "phone") =>
    SHORTCUT_ACTIONS.filter((action) => action.group === group).map((action) => {
      const row: Row = { action: action.id };
      const changed = settings.changed[action.id] !== undefined;
      const keys = bindingFor(settings, action.id);
      return (
        <li key={action.id}>
          <div className="shortcut-row">
            <span className="shortcut-name">{action.label}</span>
            {changed && (
              <button
                type="button"
                className="btn sm link-muted"
                onClick={() => {
                  if (action.keys !== null) record(row, action.keys);
                  else void save(changeBinding(settings, action.id, undefined), row);
                }}
              >
                Reset
              </button>
            )}
            {keys !== null && action.id !== "pause" && (
              <button
                type="button"
                className="icon-btn sm"
                aria-label={`Remove the keys for ${action.label}`}
                title="Remove keys"
                onClick={() => void save(changeBinding(settings, action.id, null), row)}
              >
                <Icon name="x" size="xs" />
              </button>
            )}
            <KeyRecorder value={keys} name={action.label} {...recorderProps(row)} />
          </div>
          {rowNote(row)}
        </li>
      );
    });

  return (
    <div className="settings-section">
      <div className="settings-card">
        <h3 className="label">Your shortcuts</h3>
        {settings.custom.length > 0 && (
          <ul className="shortcut-list">
            {settings.custom.map((shortcut) => {
              const row: Row = { custom: shortcut.id };
              const name = describeRun(shortcut.run, macros);
              return (
                <li key={shortcut.id}>
                  <div className="shortcut-row">
                    <span className="shortcut-name">{name}</span>
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={`Delete shortcut: ${name}`}
                      title="Delete shortcut"
                      onClick={() =>
                        void save({ ...settings, custom: settings.custom.filter((item) => item.id !== shortcut.id) }, row)
                      }
                    >
                      <Icon name="x" size="xs" />
                    </button>
                    <KeyRecorder value={shortcut.keys} name={name} {...recorderProps(row)} />
                  </div>
                  {rowNote(row)}
                </li>
              );
            })}
          </ul>
        )}
        <form className="shortcut-add" onSubmit={add}>
          <select
            className="input"
            aria-label="What the shortcut does"
            value={newKind}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "macro" || next === "text" || next === "ask") setNewKind(next);
            }}
          >
            {(["macro", "text", "ask"] as const).map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </option>
            ))}
          </select>
          {newKind === "macro" ? (
            <select
              className="input"
              aria-label="Macro"
              value={macroId}
              disabled={macros.length === 0}
              onChange={(event) => setNewMacroId(event.target.value)}
            >
              {macros.length === 0 && <option value="">Record a macro first</option>}
              {macros.map((macro) => (
                <option key={macro.id} value={macro.id}>
                  {macro.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="input"
              type="text"
              maxLength={2000}
              aria-label={newKind === "text" ? "Text to type" : "What to ask"}
              placeholder={newKind === "text" ? "Text to type on the phone" : "What the agent should do"}
              value={newText}
              onChange={(event) => setNewText(event.target.value)}
            />
          )}
          <KeyRecorder value={newKeys} name="the new shortcut" {...recorderProps("new")} />
          <button type="submit" className="btn sm primary" disabled={!canAdd}>
            Add
          </button>
        </form>
        {rowNote("new")}
        <p className="small muted">
          Macros and texts go to the selected phone. Texts are saved on this PC as they are, so don't use them for passwords.
        </p>
      </div>
      <div className="settings-card">
        <h3 className="label">Ghosthands</h3>
        <ul className="shortcut-list">{actionRows("app")}</ul>
      </div>
      <div className="settings-card">
        <h3 className="label">Selected phone</h3>
        <ul className="shortcut-list">{actionRows("phone")}</ul>
      </div>
      <p className="small muted">
        Click the keys to change them. Shortcuts work while Ghosthands is the active window, also while you type. Other
        keys, and Ctrl with C, V, X, A or Z, go to the phone.
      </p>
    </div>
  );
}
