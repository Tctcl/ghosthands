import { useState } from "react";
import type { AdapterSummary, MapSummary } from "../../../../shared/adapters/state.js";
import { ConfirmButton } from "./ConfirmButton";
import type { Run } from "./run";

export function AdapterEditor({ initial, run, onClose }: { readonly initial: string; readonly run: Run; readonly onClose: () => void }) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="settings-card"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => window.ghosthands.saveAdapter(text), "Saved.").then((ok) => {
          if (ok) onClose();
        });
      }}
    >
      <label className="label" htmlFor="adapter-text">
        Adapter
      </label>
      <textarea id="adapter-text" className="code adapter-editor" spellCheck={false} rows={18} value={text} onChange={(event) => setText(event.target.value)} />
      <p className="small muted">What Ghosthands learned about letters and pictures is kept and not shown here.</p>
      <div className="confirm-actions">
        <button type="submit" className="btn primary">
          Save
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** What Ghosthands reads and does in one app by itself. */
export function AdapterSection({ adapter, run }: { readonly adapter: AdapterSummary; readonly run: Run }) {
  const [editing, setEditing] = useState<string>();
  if (editing !== undefined) return <AdapterEditor initial={editing} run={run} onClose={() => setEditing(undefined)} />;
  return (
    <section className="settings-card" aria-label="Adapter">
      <div>
        <h3 className="label">What agents can read and do</h3>
        <p className="small muted">
          An adapter tells Ghosthands where this app's values are and what can be done
          {adapter.madeBy === undefined ? "" : `. Made by ${adapter.madeBy}`}.
        </p>
      </div>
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
      <div className="confirm-actions">
        <button
          type="button"
          className="btn"
          onClick={() =>
            void run(async () => {
              const text = await window.ghosthands.adapterText(adapter.package);
              if (text === undefined) return { ok: false, error: "That adapter is no longer saved." };
              setEditing(text);
              return { ok: true };
            }, "")
          }
        >
          Edit
        </button>
        <button type="button" className="btn" onClick={() => void run(() => window.ghosthands.exportAdapter(adapter.package), "Exported.")}>
          Export
        </button>
        <ConfirmButton label="Delete" confirm="Delete this adapter" onConfirm={() => void run(() => window.ghosthands.deleteAdapter(adapter.package), "Deleted the adapter.")} />
      </div>
    </section>
  );
}

export function WaysSection({ map, run }: { readonly map: MapSummary; readonly run: Run }) {
  return (
    <section className="settings-card" aria-label="Ways">
      <div>
        <h3 className="label">Ways through the app</h3>
        <p className="small muted">
          Knows {map.screens} screens and {map.ways} ways between them, so agents can go there again in one step. Only fingerprints are
          kept, never names, messages or other text from the screen.
        </p>
      </div>
      <div className="confirm-actions">
        <ConfirmButton label="Forget" confirm="Forget these ways" onConfirm={() => void run(() => window.ghosthands.forgetMap(map.package), "Forgot the ways.")} />
      </div>
    </section>
  );
}
