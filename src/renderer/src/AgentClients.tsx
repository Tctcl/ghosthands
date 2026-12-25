import { useCallback, useEffect, useState } from "react";
import type {
  ClientConfigAction,
  ClientConfigPreview,
  ConfigureClientResult,
  ClientInfo,
} from "../../shared/api.js";
import { diffConfig, type DiffRow } from "../../shared/configDiff.js";
import { clientRowState, confirmActionLabel, formatClientResult, type ClientPrimaryAction } from "./clientSetup";

function markerFor(kind: DiffRow["kind"]): string {
  switch (kind) {
    case "added":
      return "+";
    case "removed":
      return "-";
    case "gap":
      return "…";
    case "context":
      return " ";
  }
}

function lineNumberFor(row: DiffRow): string {
  if (row.kind === "added") return row.newLine === undefined ? "" : String(row.newLine);
  if (row.kind === "removed") return row.oldLine === undefined ? "" : String(row.oldLine);
  if (row.kind === "context") return row.newLine === undefined ? "" : String(row.newLine);
  return "";
}

function PreviewDiff({ preview }: { preview: Extract<ClientConfigPreview, { ok: true }> }) {
  const rows = diffConfig(preview.before, preview.after);
  return (
    <div className="client-diff" role="group" aria-label="Config preview">
      {rows.length === 0 ? (
        <p className="small muted">The config already matches. Writing it again keeps the same content.</p>
      ) : (
        rows.map((row, index) => (
          <div key={index} className={`diff-row diff-${row.kind}`}>
            <span className="diff-marker" aria-hidden="true">
              {markerFor(row.kind)}
            </span>
            <span className="diff-line" aria-hidden="true">
              {lineNumberFor(row)}
            </span>
            <span className="diff-text">{row.text === "" ? " " : row.text}</span>
          </div>
        ))
      )}
    </div>
  );
}

/** Supported MCP clients as rows: detected/configured state, config path, preview and apply. */
export function AgentClients() {
  const [clients, setClients] = useState<readonly ClientInfo[]>();
  const [loadError, setLoadError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [preview, setPreview] = useState<{
    readonly id: string;
    readonly action: ClientConfigAction;
    readonly data: ClientConfigPreview;
  }>();
  const [results, setResults] = useState<Readonly<Record<string, ConfigureClientResult>>>({});

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const list = await window.ghosthands.listClients();
      setClients(list);
      setLoadError(undefined);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.listClients().then(
      (list) => {
        if (cancelled) return;
        setClients(list);
        setLoadError(undefined);
      },
      (cause: unknown) => {
        if (!cancelled) setLoadError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const openPreview = async (id: string, requested: ClientPrimaryAction | "remove"): Promise<void> => {
    const action: ClientConfigAction = requested === "remove" ? "remove" : "setup";
    setBusyId(id);
    setFailure(undefined);
    try {
      const data = await window.ghosthands.previewClient(id, action);
      setPreview({ id, action, data });
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : String(cause));
      setPreview(undefined);
    } finally {
      setBusyId(undefined);
    }
  };

  const applyPreview = async (): Promise<void> => {
    const current = preview;
    if (current === undefined || busyId !== undefined || !current.data.ok) return;
    setBusyId(current.id);
    setFailure(undefined);
    try {
      const outcome =
        current.action === "remove"
          ? await window.ghosthands.removeClients([current.id])
          : await window.ghosthands.configureClients([current.id]);
      const result = outcome[0];
      if (result === undefined) {
        setFailure("The config file was not changed. Try again.");
      } else {
        setResults((previous) => ({ ...previous, [current.id]: result }));
      }
      setPreview(undefined);
      await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyId(undefined);
    }
  };

  const previewFor = (client: ClientInfo): { action: ClientConfigAction; data: ClientConfigPreview } | undefined => {
    if (preview === undefined || preview.id !== client.id) return undefined;
    return { action: preview.action, data: preview.data };
  };

  return (
    <section className="panel-section client-section">
      <div className="section-label">
        <span>Supported clients</span>
        <span className="label-extra">
          {clients === undefined ? "Checking" : `${clients.filter((client) => client.configured).length} configured`}
        </span>
      </div>
      <p className="small muted">
        Ghosthands edits the config file of the app you pick and keeps a backup of each existing file it changes. You see
        the exact change before anything is written. The app starts Ghosthands by itself when it needs a phone, except with
        the AppImage. Each app gets a token of its own, so you can give it a phone under Settings, Agents and permissions.
      </p>
      {loadError !== undefined && (
        <p className="small error-text" role="alert">
          {loadError}
        </p>
      )}
      {failure !== undefined && (
        <p className="small error-text" role="alert">
          {failure}
        </p>
      )}
      {clients === undefined && loadError === undefined ? (
        <p className="small muted">Looking for MCP clients on this computer.</p>
      ) : clients !== undefined && clients.length === 0 ? (
        <p className="small muted">No supported clients were found.</p>
      ) : (
        <ul className="client-list">
          {(clients ?? []).map((client) => {
            const state = clientRowState(client);
            const active = previewFor(client);
            const result = results[client.id];
            const disabled = busyId !== undefined || !client.supported;
            return (
              <li key={client.id} className="client-row">
                <div className="client-row-head">
                  <div className="client-row-copy">
                    <span className="client-row-name">{client.name}</span>
                    <span className="client-badges">
                      <span className={state.detected ? "client-chip ok" : "client-chip"}>{state.detectedLabel}</span>
                      <span className={state.configured && state.upToDate ? "client-chip ok" : state.configured ? "client-chip warn" : "client-chip"}>
                        {state.configuredLabel}
                      </span>
                    </span>
                  </div>
                  <div className="client-actions">
                    <button
                      type="button"
                      className="btn xs primary"
                      disabled={disabled}
                      onClick={() => void openPreview(client.id, state.primaryAction)}
                    >
                      {state.primaryLabel}
                    </button>
                    {state.canRemove && (
                      <button
                        type="button"
                        className="btn xs danger"
                        disabled={disabled}
                        onClick={() => void openPreview(client.id, "remove")}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                <code className="client-path code">{state.path}</code>
                {client.supported !== true && client.reason !== undefined && (
                  <p className="small muted">{client.reason}</p>
                )}
                {result !== undefined && (
                  <p className={result.ok ? "small client-result" : "small error-text client-result"} role="status">
                    {formatClientResult(result.ok, result.message)}
                  </p>
                )}
                {active !== undefined && (
                  <div className="client-preview">
                    <div className="client-preview-head">
                      <span className="label">
                        {active.action === "remove" ? "Preview removal" : "Preview changes"}
                      </span>
                      <span className="small muted">{client.configPath}</span>
                    </div>
                    {active.data.ok ? (
                      <>
                        <PreviewDiff preview={active.data} />
                        <p className="small muted">
                          {active.data.backupPath !== undefined
                            ? `A backup of the current file is saved at ${active.data.backupPath}.`
                            : "A new config file is created."}
                        </p>
                        <div className="client-preview-actions">
                          <button
                            type="button"
                            className="btn xs"
                            disabled={busyId !== undefined}
                            onClick={() => setPreview(undefined)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn xs primary"
                            disabled={busyId !== undefined}
                            onClick={() => void applyPreview()}
                          >
                            {busyId === client.id
                              ? "Writing"
                              : confirmActionLabel(active.action, active.data.changed)}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="small error-text">{active.data.error}</p>
                        <div className="client-preview-actions">
                          <button type="button" className="btn xs" onClick={() => setPreview(undefined)}>
                            Close
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="client-section-actions">
        <button type="button" className="btn xs" disabled={busyId !== undefined} onClick={() => void refresh()}>
          Check again
        </button>
      </div>
    </section>
  );
}
