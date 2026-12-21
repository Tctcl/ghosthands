import { useState } from "react";

export interface ConfigureClient {
  readonly id: string;
  readonly name: string;
  readonly detected: boolean;
  readonly supported: boolean;
  readonly reason?: string;
}

export interface ConfigureResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

export interface ConfigureDialogProps {
  readonly clients: readonly ConfigureClient[];
  readonly onApply: (ids: string[]) => Promise<ConfigureResult[]>;
  readonly onClose: () => void;
  /** Rendered inside the settings page instead of as its own dialog. */
  readonly embedded?: boolean;
}

/** Lets the user add Ghosthands to the MCP clients installed on this computer. */
export function ConfigureDialog({ clients, onApply, onClose, embedded = false }: ConfigureDialogProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(clients.filter((client) => client.detected && client.supported).map((client) => client.id)),
  );
  const [applying, setApplying] = useState(false);
  const [results, setResults] = useState<readonly ConfigureResult[]>();
  const [failure, setFailure] = useState<string>();

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const apply = async () => {
    const ids = clients
      .filter((client) => client.supported && selected.has(client.id))
      .map((client) => client.id);
    setApplying(true);
    setFailure(undefined);
    try {
      const outcome = await onApply(ids);
      setResults(outcome);
    } catch {
      setFailure("Could not write the config files. Try again.");
    } finally {
      setApplying(false);
    }
  };

  const body = (
    <div className={embedded ? "dialog embedded" : "dialog"} role={embedded ? "region" : "dialog"} aria-modal={embedded ? undefined : true} aria-labelledby="configure-title">
      <h2 id="configure-title" className="heading">
        Configure agents
      </h2>
      <p className="body">
        Ghosthands edits the config files of the apps you pick and keeps a backup of each file it changes.
      </p>
      <ul className="configure-list">
        {clients.map((client) => {
          const checked = client.supported && selected.has(client.id);
          return (
            <li key={client.id} className="configure-item">
              <label className={`configure-row${client.supported ? "" : " disabled"}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!client.supported || applying}
                  onChange={() => toggle(client.id)}
                />
                <span className="configure-name">{client.name}</span>
                {client.supported && !client.detected && <span className="small muted">Not detected</span>}
              </label>
              {!client.supported && client.reason !== undefined && (
                <p className="small muted configure-reason">{client.reason}</p>
              )}
            </li>
          );
        })}
      </ul>
      {results !== undefined && results.length > 0 && (
        <ul className="configure-results" aria-label="Results">
          {results.map((result) => {
            const name = clients.find((client) => client.id === result.id)?.name ?? result.id;
            return (
              <li key={result.id} className={result.ok ? "small" : "small error-text"}>
                <strong>{name}:</strong> {result.message}
              </li>
            );
          })}
        </ul>
      )}
      {failure !== undefined && <p className="small error-text">{failure}</p>}
      <div className="dialog-actions">
        {!embedded && (
          <button type="button" className="button" onClick={onClose} disabled={applying} autoFocus>
            Close
          </button>
        )}
        <button
          type="button"
          className="button primary"
          onClick={() => void apply()}
          disabled={applying || selected.size === 0}
        >
          {applying ? "Applying..." : "Apply"}
        </button>
      </div>
    </div>
  );
  return embedded ? body : <div className="dialog-backdrop" role="presentation">{body}</div>;
}
