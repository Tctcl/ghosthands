import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../Icons";
import type { CommandGroup, CommandItem } from "./catalog";
import { rankByQuery } from "./search";

type CommandMode = "commands" | "ask";

const GROUP_LABELS: Readonly<Record<CommandGroup, string>> = {
  panel: "Selected panel",
  device: "Devices",
  screen: "Screens",
  setting: "Settings",
  action: "Actions",
};

function groupHeading(item: CommandItem, contextLabel: string | undefined): string {
  if (item.group === "panel") {
    return contextLabel === undefined || contextLabel === ""
      ? "Selected panel"
      : `Selected panel · ${contextLabel}`;
  }
  return GROUP_LABELS[item.group];
}

/** The Ctrl+K command bar: fuzzy command search, quick actions on the selected panel, and an Ask an agent slot. */
export function CommandBar({
  open,
  onClose,
  items,
  askAgent,
  contextLabel,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly items: readonly CommandItem[];
  readonly contextLabel?: string | undefined;
  readonly askAgent?: ReactNode;
}) {
  const [mode, setMode] = useState<CommandMode>("commands");
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [promptItem, setPromptItem] = useState<CommandItem>();
  const [promptText, setPromptText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => rankByQuery(mode === "commands" ? query : "", items), [items, mode, query]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (promptItem !== undefined) requestAnimationFrame(() => promptRef.current?.focus());
  }, [promptItem]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (promptItem !== undefined) {
          setPromptItem(undefined);
          setPromptText("");
          requestAnimationFrame(() => inputRef.current?.focus());
          return;
        }
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, open, promptItem]);

  if (!open) return null;

  const runItem = (item: CommandItem): void => {
    if (item.prompt !== undefined) {
      setPromptItem(item);
      setPromptText("");
      return;
    }
    item.run();
    onClose();
  };

  const goToMode = (next: CommandMode): void => {
    setMode(next);
    setSelectedIndex(0);
    setPromptItem(undefined);
    if (next === "commands") requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((index) => (results.length === 0 ? 0 : (index + 1) % results.length));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length));
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setSelectedIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setSelectedIndex(Math.max(0, results.length - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = results[selectedIndex];
      if (item !== undefined) runItem(item);
    }
  };

  const submitPrompt = (): void => {
    const item = promptItem;
    const value = promptText.trim();
    if (item?.prompt === undefined || value === "") return;
    item.prompt.submit(value);
    setPromptItem(undefined);
    setPromptText("");
    onClose();
  };

  const visibleResults = results.slice(0, 40);
  const selected = visibleResults[selectedIndex];

  return (
    <div
      className="cmd-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="command-bar" role="dialog" aria-modal="true" aria-label="Command bar">
        <div className="cmd-head">
          <div className="cmd-modes" role="tablist" aria-label="Command bar mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "commands"}
              className={mode === "commands" ? "cmd-mode active" : "cmd-mode"}
              onClick={() => goToMode("commands")}
            >
              <Icon name="search" size="sm" />
              Commands
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "ask"}
              className={mode === "ask" ? "cmd-mode active" : "cmd-mode"}
              onClick={() => goToMode("ask")}
            >
              <Icon name="terminal" size="sm" />
              Ask an agent
            </button>
          </div>
          <kbd>Ctrl K</kbd>
          <button type="button" className="icon-btn sm" aria-label="Close command bar" onClick={onClose}>
            <Icon name="x" size="sm" />
          </button>
        </div>

        {mode === "ask" ? (
          <div className="cmd-ask">
            {askAgent ?? (
              <p className="cmd-empty">
                Ask an agent is not connected in this build. Use the Agents entry in the sidebar to configure one.
              </p>
            )}
          </div>
        ) : promptItem?.prompt !== undefined ? (
          <div className="cmd-prompt">
            <div className="cmd-prompt-head">
              <button
                type="button"
                className="cmd-back"
                onClick={() => {
                  setPromptItem(undefined);
                  setPromptText("");
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
              >
                <Icon name="back" size="sm" />
                Back
              </button>
              <span className="cmd-prompt-label">{promptItem.prompt.label}</span>
            </div>
            <div className="cmd-prompt-row">
              <input
                ref={promptRef}
                className="cmd-input"
                type="text"
                value={promptText}
                placeholder={promptItem.prompt.placeholder}
                aria-label={promptItem.prompt.label}
                onChange={(event) => setPromptText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submitPrompt();
                  }
                }}
              />
              <button type="button" className="btn primary sm" disabled={promptText.trim() === ""} onClick={submitPrompt}>
                Send
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="cmd-search-row">
              <Icon name="search" size="sm" />
              <input
                ref={inputRef}
                className="cmd-input"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmd-results"
                aria-activedescendant={selected === undefined ? undefined : `cmd-item-${selected.id}`}
                aria-label="Search or run a command"
                value={query}
                placeholder="Type a command or device"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={onInputKeyDown}
              />
            </div>
            <div id="cmd-results" className="cmd-list" role="listbox" aria-label="Commands">
              {visibleResults.length === 0 ? (
                <p className="cmd-empty">No commands match that search.</p>
              ) : (
                visibleResults.map((item, index) => {
                  const previous = index > 0 ? visibleResults[index - 1] : undefined;
                  const showGroup = previous === undefined || previous.group !== item.group;
                  return (
                    <div key={item.id}>
                      {showGroup && <div className="cmd-group-label">{groupHeading(item, contextLabel)}</div>}
                      <button
                        id={`cmd-item-${item.id}`}
                        type="button"
                        role="option"
                        aria-selected={index === selectedIndex}
                        className={index === selectedIndex ? "cmd-item selected" : "cmd-item"}
                        onMouseEnter={() => setSelectedIndex(index)}
                        onClick={() => runItem(item)}
                      >
                        <span className="cmd-item-icon">
                          <Icon name={item.icon} size="sm" />
                        </span>
                        <span className="cmd-item-copy">
                          <span className="cmd-item-title">{item.title}</span>
                          {item.subtitle !== undefined && <span className="cmd-item-sub">{item.subtitle}</span>}
                        </span>
                        {index === selectedIndex && <kbd>Enter</kbd>}
                        {item.hint !== undefined && <span className="cmd-item-hint">{item.hint}</span>}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
