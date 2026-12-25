import { useState } from "react";
import { KNOWLEDGE_TYPES, knowledgeFileName, newPage, type KnowledgeFile, type KnowledgeScope, type KnowledgeType } from "../../../../shared/knowledge.js";
import { ConfirmButton } from "./ConfirmButton";
import type { Run } from "./run";

const TYPE_LABELS: Readonly<Record<KnowledgeType, string>> = { note: "Notes", research: "Research", lesson: "Lessons" };

function PageEntries({ page }: { readonly page: KnowledgeFile }) {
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

/** One page of what agents and the user know, with a plain text editor. */
export function KnowledgeSection({
  title,
  about,
  name,
  page,
  run,
  startEditing = false,
}: {
  readonly title: string;
  readonly about: KnowledgeScope;
  readonly name: string;
  readonly page: KnowledgeFile | undefined;
  readonly run: Run;
  readonly startEditing?: boolean;
}) {
  const file = knowledgeFileName(about, name);
  const [text, setText] = useState<string | undefined>(startEditing ? (page?.text ?? newPage(about, name)) : undefined);
  if (file === undefined) return null;
  const fieldId = `knowledge-${file}`;
  return (
    <section className="settings-card" aria-label={title}>
      <div>
        <h3 className="label">{title}</h3>
        {page !== undefined && (page.kinds.length > 0 || page.companies.length > 0) && (
          <p className="small muted">Also uses: {[...page.kinds, ...page.companies].join(", ")}</p>
        )}
      </div>
      {text === undefined ? (
        <>
          {page === undefined || page.entries.length === 0 ? <p className="small muted">Nothing saved yet. Agents add to this while they work.</p> : <PageEntries page={page} />}
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => setText(page?.text ?? newPage(about, name))}>
              {page === undefined ? "Write something" : "Edit"}
            </button>
            {page !== undefined && <ConfirmButton label="Delete" confirm="Delete this page" onConfirm={() => void run(() => window.ghosthands.deleteKnowledge(file), "Deleted the page.")} />}
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => window.ghosthands.saveKnowledge(file, text), "Saved.").then((ok) => {
              if (ok) setText(undefined);
            });
          }}
        >
          <label className="small" htmlFor={fieldId}>
            One line per entry, starting with a dash, under Notes, Research or Lessons. Agents send what they read to their AI provider, so
            leave out anything private.
          </label>
          <textarea id={fieldId} className="code adapter-editor" rows={14} value={text} onChange={(event) => setText(event.target.value)} />
          <div className="confirm-actions">
            <button type="submit" className="btn primary">
              Save
            </button>
            <button type="button" className="btn" onClick={() => setText(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
