import { useCallback, useEffect, useState } from "react";
import {
  KNOWLEDGE_SCOPES,
  KNOWLEDGE_TYPES,
  knowledgeFileName,
  knowledgeName,
  newPage,
  pageTitle,
  type KnowledgeFile,
  type KnowledgeResult,
  type KnowledgeScope,
  type KnowledgeType,
} from "../../../shared/knowledge.js";

const SCOPE_LABELS: Readonly<Record<KnowledgeScope, string>> = {
  app: "One app",
  kind: "A kind of app",
  company: "Apps by a company",
  maker: "Phones by a maker",
  everything: "Every app and phone",
};
const NAME_HINTS: Readonly<Record<KnowledgeScope, string>> = {
  app: "com.example.app",
  kind: "chess",
  company: "supercell",
  maker: "google",
  everything: "",
};
const TYPE_LABELS: Readonly<Record<KnowledgeType, string>> = { note: "Notes", research: "Research", lesson: "Lessons" };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function PageEntries({ page }: { readonly page: KnowledgeFile }) {
  if (page.entries.length === 0) return <p className="small muted">Nothing on this page yet.</p>;
  return (
    <div className="adapter-details small">
      <dl>
        {KNOWLEDGE_TYPES.map((type) => {
          const entries = page.entries.filter((entry) => entry.type === type);
          if (entries.length === 0) return null;
          return (
            <div key={type}>
              <dt>{TYPE_LABELS[type]}</dt>
              <dd>
                <ul className="knowledge-list">
                  {entries.map((entry, index) => (
                    <li key={`${entry.id}-${index}`}>
                      {entry.text}{" "}
                      <span className="muted">{[entry.by ?? "you", entry.date, entry.source].filter((part) => part !== undefined).join(", ")}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** Everything agents and the user know about apps and phones, as pages of plain text. */
export function KnowledgeSettings() {
  const [pages, setPages] = useState<readonly KnowledgeFile[]>();
  const [editing, setEditing] = useState<{ readonly file: string; readonly title: string; readonly text: string }>();
  const [about, setAbout] = useState<KnowledgeScope>("app");
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();

  const load = useCallback(
    () =>
      window.ghosthands.listKnowledge().then(setPages, (cause: unknown) => {
        setError(errorText(cause));
      }),
    [],
  );
  useEffect(() => {
    void load();
    // Agents save while this page is open.
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (work: () => Promise<KnowledgeResult>, done: string): Promise<boolean> => {
    setMessage(undefined);
    try {
      const result = await work();
      setError(result.ok ? undefined : result.error);
      if (result.ok) setMessage(done);
      await load();
      return result.ok;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const create = (): void => {
    const short = about === "app" ? name.trim() : knowledgeName(name);
    const file = knowledgeFileName(about, short);
    if (file === undefined) {
      setError(about === "app" ? "Enter the app's package name, such as com.example.app." : "Enter a short name.");
      return;
    }
    const page = { about, name: about === "everything" ? "everything" : short };
    setError(undefined);
    setMessage(undefined);
    setEditing({ file, title: pageTitle(page), text: pages?.find((item) => item.file === file)?.text ?? newPage(page.about, page.name) });
  };

  return (
    <section className="settings-section" aria-label="Knowledge">
      <div className="settings-card">
        <p className="small muted">
          Agents save what worked, what failed and what they looked up, and get it back the next time they open the app. You can
          write here too. Agents can't change your lines. Everything stays on this PC, but agents that read a page send it to their
          AI provider, so leave out anything private.
        </p>
        <form
          className="knowledge-new"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <label>
            <span className="small">Applies to</span>
            <select className="input" value={about} onChange={(event) => setAbout(KNOWLEDGE_SCOPES.find((item) => item === event.target.value) ?? "app")}>
              {KNOWLEDGE_SCOPES.map((scope) => (
                <option key={scope} value={scope}>
                  {SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </label>
          {about !== "everything" && (
            <label>
              <span className="small">{about === "app" ? "Package name" : "Name"}</span>
              <input className="input" value={name} placeholder={NAME_HINTS[about]} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <button type="submit" className="btn">
            Write a page
          </button>
          <button type="button" className="btn" onClick={() => void window.ghosthands.openKnowledgeFolder()}>
            Open folder
          </button>
        </form>
      </div>

      {editing !== undefined && (
        <form
          className="settings-card"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => window.ghosthands.saveKnowledge(editing.file, editing.text), "Saved.").then((ok) => {
              if (ok) setEditing(undefined);
            });
          }}
        >
          <label className="label" htmlFor="knowledge-text">
            {editing.title}
          </label>
          <textarea
            id="knowledge-text"
            className="code adapter-editor"
            rows={18}
            value={editing.text}
            onChange={(event) => setEditing({ ...editing, text: event.target.value })}
          />
          <p className="small muted">One line per entry, starting with a dash, under Notes, Research or Lessons.</p>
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

      {pages?.length === 0 && <p className="small muted">Nothing saved yet. Agents add to this while they work.</p>}
      {pages?.map((page) => (
        <article key={page.file} className="settings-card">
          <div className="settings-card-head">
            <div>
              <strong>{pageTitle(page)}</strong>
              {(page.kinds.length > 0 || page.companies.length > 0) && (
                <div className="small muted">Also uses: {[...page.kinds, ...page.companies].join(", ")}</div>
              )}
            </div>
          </div>
          <PageEntries page={page} />
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => setEditing({ file: page.file, title: pageTitle(page), text: page.text })}>
              Edit
            </button>
            {removing === page.file ? (
              <>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    setRemoving(undefined);
                    void run(() => window.ghosthands.deleteKnowledge(page.file), "Deleted.");
                  }}
                >
                  Delete this page
                </button>
                <button type="button" className="btn" onClick={() => setRemoving(undefined)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setRemoving(page.file)}>
                Delete
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
