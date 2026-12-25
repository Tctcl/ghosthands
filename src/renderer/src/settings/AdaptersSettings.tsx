import { useCallback, useEffect, useState } from "react";
import { RecognitionCard } from "./RecognitionCard";
import type { AdapterSummary, MapSummary } from "../../../shared/adapters/state.js";

const NEW_ADAPTER = `{
  "package": "com.example.app",
  "name": "Example",
  "notes": "",
  "points": {},
  "screens": {},
  "rules": []
}
`;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function AdapterDetails({ adapter }: { adapter: AdapterSummary }) {
  return (
    <div className="adapter-details small">
      {adapter.notes !== "" && <p>{adapter.notes}</p>}
      <dl>
        {adapter.screens.map((screen) => (
          <div key={screen.name}>
            <dt className="code">{screen.name}</dt>
            <dd>
              {screen.stop && "Everything stops here. "}
              {screen.values.length > 0 && `Reads ${screen.values.join(", ")}. `}
              {screen.actions.length > 0 && `Can ${screen.actions.join("; ")}.`}
            </dd>
          </div>
        ))}
        {adapter.rules.length > 0 && (
          <div>
            <dt>Rules</dt>
            <dd>{adapter.rules.join("; ")}</dd>
          </div>
        )}
        {Object.entries(adapter.learned).map(([set, labels]) => (
          <div key={set}>
            <dt className="code">{set}</dt>
            <dd>Knows {labels.join(", ")}.</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The adapters agents wrote or the user imported: what each one reads and does, and a plain text editor. */
export function AdaptersSettings() {
  const [adapters, setAdapters] = useState<readonly AdapterSummary[]>();
  const [maps, setMaps] = useState<readonly MapSummary[]>([]);
  const [editing, setEditing] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();

  const load = useCallback(async (): Promise<void> => {
    try {
      setAdapters(await window.ghosthands.listAdapters());
      setMaps(await window.ghosthands.listMaps());
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([window.ghosthands.listAdapters(), window.ghosthands.listMaps()]).then(
      ([list, known]) => {
        if (!active) return;
        setAdapters(list);
        setMaps(known);
      },
      (cause: unknown) => {
        if (active) setError(errorText(cause));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const run = async (
    work: () => Promise<{ readonly ok: boolean; readonly error?: string; readonly cancelled?: boolean }>,
    done: string,
  ): Promise<boolean> => {
    setError(undefined);
    setMessage(undefined);
    try {
      const result = await work();
      if (!result.ok) {
        if (result.cancelled !== true) setError(result.error ?? "That didn't work. Try again.");
        return false;
      }
      setMessage(done);
      await load();
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const edit = async (packageName: string): Promise<void> => {
    setError(undefined);
    setMessage(undefined);
    const text = await window.ghosthands.adapterText(packageName);
    if (text === undefined) setError("That adapter is no longer saved.");
    else setEditing(text);
  };

  return (
    <section className="settings-section" aria-label="App adapters">
      <div className="settings-card">
        <p className="small muted">
          An adapter teaches Ghosthands one app or game: where its values are and what can be done. Agents then read numbers and
          use named actions instead of looking at screenshots. Agents write adapters themselves. You can change, share and import them.
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={() => setEditing(NEW_ADAPTER)}>
            New
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void run(() => window.ghosthands.importAdapter(), "Imported. Read its notes and rules below before an agent uses it.")}
          >
            Import
          </button>
        </div>
      </div>

      {editing !== undefined && (
        <form
          className="settings-card"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => window.ghosthands.saveAdapter(editing), "Saved.").then((ok) => {
              if (ok) setEditing(undefined);
            });
          }}
        >
          <label className="label" htmlFor="adapter-text">
            Adapter
          </label>
          <textarea
            id="adapter-text"
            className="code adapter-editor"
            spellCheck={false}
            rows={18}
            value={editing}
            onChange={(event) => setEditing(event.target.value)}
          />
          <p className="small muted">What Ghosthands learned about letters and pictures is kept and not shown here.</p>
          <div className="confirm-actions">
            <button type="submit" className="btn primary">
              Save
            </button>
            <button type="button" className="btn" onClick={() => setEditing(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error !== undefined && (
        <p className="small error" role="alert">
          {error}
        </p>
      )}
      {message !== undefined && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}

      {adapters?.length === 0 && <p className="small muted">No adapters yet. Ask an agent to write one for an app you use together.</p>}
      {adapters?.map((adapter) => (
        <article key={adapter.package} className="settings-card">
          <div className="settings-card-head">
            <div>
              <strong>{adapter.name}</strong>
              <div className="small muted">
                <span className="code">{adapter.package}</span>
                {adapter.madeBy === undefined ? "" : `, made by ${adapter.madeBy}`}
              </div>
            </div>
          </div>
          <AdapterDetails adapter={adapter} />
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => void edit(adapter.package)}>
              Edit
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void run(() => window.ghosthands.exportAdapter(adapter.package), "Exported.")}
            >
              Export
            </button>
            {removing === adapter.package ? (
              <>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    setRemoving(undefined);
                    void run(() => window.ghosthands.deleteAdapter(adapter.package), `Deleted ${adapter.name}.`);
                  }}
                >
                  Delete {adapter.name}
                </button>
                <button type="button" className="btn" onClick={() => setRemoving(undefined)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setRemoving(adapter.package)}>
                Delete
              </button>
            )}
          </div>
        </article>
      ))}

      <RecognitionCard />

      <div className="settings-card">
        <h3 className="label">Ways in normal apps</h3>
        <p className="small muted">
          While agents use an app, Ghosthands remembers which tap leads to which screen, so they can go there again in one step. It
          keeps fingerprints only, never names, messages or other text from the screen.
        </p>
        {maps.length === 0 && <p className="small muted">Nothing learned yet.</p>}
        {maps.map((map) => (
          <div key={map.package} className="settings-card-head">
            <span className="small">
              <span className="code">{map.package}</span>: {map.screens} screens, {map.ways} ways
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => void run(() => window.ghosthands.forgetMap(map.package), `Forgot the ways in ${map.package}.`)}
            >
              Forget
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
