import { useCallback, useEffect, useRef, useState } from "react";
import type { AdapterSummary, MapSummary } from "../../../../shared/adapters/state.js";
import { appName, type AppNames } from "../../../../shared/app-names.js";
import { gamePackageSchema } from "../../../../shared/games.js";
import { KNOWLEDGE_SCOPES, knowledgeFileName, knowledgeName, pageTitle, type KnowledgeFile, type KnowledgeScope } from "../../../../shared/knowledge.js";
import { parseScope, scopeLabel, type ScopeKind } from "../../../../shared/scope.js";
import type { WrittenHelper } from "../../../../shared/written-helpers.js";
import { Icon } from "../../Icons";
import { useAppNames } from "../../useAppNames";
import { RecognitionCard } from "../RecognitionCard";
import { AdapterEditor, AdapterSection, WaysSection } from "./AdapterSection";
import { HelperSection } from "./HelperSection";
import { KnowledgeSection } from "./KnowledgeSection";
import type { Run } from "./run";

export interface Known {
  readonly adapters: readonly AdapterSummary[];
  readonly maps: readonly MapSummary[];
  readonly helpers: readonly WrittenHelper[];
  readonly pages: readonly KnowledgeFile[];
}

export interface AppEntry {
  readonly scope: string;
  readonly kind: ScopeKind;
  /** The Android package, for apps and for data kept by package. */
  readonly package?: string;
  readonly adapter: AdapterSummary | undefined;
  readonly map: MapSummary | undefined;
  readonly helper: WrittenHelper | undefined;
  readonly page: KnowledgeFile | undefined;
}

type Open =
  | { readonly kind: "app"; readonly scope: string }
  | { readonly kind: "shared"; readonly about: KnowledgeScope; readonly name: string; readonly editing: boolean }
  | { readonly kind: "adapter" };

const SCOPE_LABELS: Readonly<Record<Exclude<KnowledgeScope, "app">, string>> = {
  kind: "A kind of app",
  company: "Apps by a company",
  maker: "Phones by a maker",
  everything: "Every app and phone",
};
const NAME_HINTS: Readonly<Record<KnowledgeScope, string>> = { app: "", kind: "chess", company: "supercell", maker: "google", everything: "" };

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

function scopeOfHelper(helper: WrittenHelper): string {
  const parsed = parseScope(helper.scope);
  if (parsed !== undefined) return `${parsed.kind}:${parsed.target}`;
  return helper.scope;
}

export function appsOf({ adapters, maps, helpers, pages }: Known): AppEntry[] {
  const own = pages.filter((page) => page.about === "app");
  const helperByPackage = new Map<string, WrittenHelper>();
  const otherHelpers: WrittenHelper[] = [];
  for (const helper of helpers) {
    const parsed = parseScope(scopeOfHelper(helper));
    if (parsed?.kind === "android") helperByPackage.set(parsed.target, helper);
    else otherHelpers.push(helper);
  }
  const packages = new Set([...adapters.map((item) => item.package), ...maps.map((item) => item.package), ...helperByPackage.keys(), ...own.map((page) => page.name)]);
  const apps = [...packages].map((packageName): AppEntry => ({
    scope: `android:${packageName}`,
    kind: "android",
    package: packageName,
    adapter: adapters.find((item) => item.package === packageName),
    map: maps.find((item) => item.package === packageName),
    helper: helperByPackage.get(packageName),
    page: own.find((page) => page.name === packageName),
  }));
  const others = otherHelpers.map((helper): AppEntry => {
    const scope = scopeOfHelper(helper);
    const parsed = parseScope(scope);
    return {
      scope,
      kind: parsed?.kind ?? "android",
      ...(parsed?.kind === "android" ? { package: parsed.target } : {}),
      adapter: undefined,
      map: undefined,
      helper,
      page: undefined,
    };
  });
  return [...apps, ...others];
}

/** A person's name for a website, program or app. */
export function nameOf(app: AppEntry, names: AppNames): string {
  if (app.kind === "web") return scopeLabel(app.scope);
  if (app.kind === "desktop") return scopeLabel(app.scope).replace(/\.exe$/i, "");
  const packageName = app.package ?? scopeLabel(app.scope);
  const name = appName(packageName, names);
  return name === packageName ? (app.adapter?.name ?? name) : name;
}

/** The icon for a website or program, or undefined for an Android app that shows its name instead. */
export function appIcon(app: AppEntry): "globe" | "monitor" | undefined {
  return app.kind === "web" ? "globe" : app.kind === "desktop" ? "monitor" : undefined;
}

function summaryOf({ adapter, helper, map, page }: AppEntry): string {
  const count = page?.entries.length ?? 0;
  const parts = [
    ...(adapter === undefined ? [] : ["adapter"]),
    ...(helper?.allowed === undefined ? [] : ["helper"]),
    ...(count === 0 ? [] : [`${count} saved ${count === 1 ? "thing" : "things"}`]),
    ...(map === undefined ? [] : [`${map.screens} known screens`]),
  ];
  const text = parts.join(", ");
  return text === "" ? "Nothing in use yet" : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function AppView({ app, run }: { readonly app: AppEntry; readonly run: Run }) {
  return (
    <>
      {app.helper !== undefined && <HelperSection helper={app.helper} run={run} />}
      {app.adapter !== undefined && <AdapterSection adapter={app.adapter} run={run} />}
      {app.package !== undefined && (
        <KnowledgeSection title="What agents learned" about="app" name={app.package} page={app.page} run={run} />
      )}
      {app.map !== undefined && <WaysSection map={app.map} run={run} />}
    </>
  );
}

/** Everything Ghosthands knows about each app: what it reads, what agents learned and which helpers may run. */
export function AppsSettings() {
  const [known, setKnown] = useState<Known>();
  const [open, setOpen] = useState<Open>();
  const [about, setAbout] = useState<KnowledgeScope>("kind");
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const back = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [adapters, maps, helpers, pages] = await Promise.all([
        window.ghosthands.listAdapters(),
        window.ghosthands.listMaps(),
        window.ghosthands.listWrittenHelpers(),
        window.ghosthands.listKnowledge(),
      ]);
      setKnown({ adapters, maps, helpers, pages });
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);
  useEffect(() => {
    // Agents save while this page is open.
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 3000);
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "helpers") void load();
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      unsubscribe();
    };
  }, [load]);
  useEffect(() => {
    if (open !== undefined) back.current?.focus();
  }, [open]);

  const run: Run = async (work, done) => {
    setError(undefined);
    setMessage(undefined);
    try {
      const result = await work();
      if (!result.ok) {
        if (result.cancelled !== true) setError(result.error ?? "That didn't work. Try again.");
        return false;
      }
      if (done !== "") setMessage(done);
      await load();
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };
  const show = (next: Open | undefined): void => {
    setError(undefined);
    setMessage(undefined);
    setOpen(next);
  };

  const apps = known === undefined ? [] : appsOf(known);
  const names = useAppNames(apps.flatMap((app) => (app.package === undefined ? [] : [app.package])).filter((name) => gamePackageSchema.safeParse(name).success));
  const sorted = apps.toSorted(
    (a, b) => Number(b.helper?.waiting !== undefined) - Number(a.helper?.waiting !== undefined) || nameOf(a, names).localeCompare(nameOf(b, names)),
  );
  const shared = known?.pages.filter((page) => page.about !== "app") ?? [];

  const notices = (
    <>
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
    </>
  );

  if (open !== undefined) {
    const app = open.kind === "app" ? apps.find((item) => item.scope === open.scope) : undefined;
    return (
      <section className="settings-section" aria-label="App">
        <div className="apps-head">
          <button ref={back} type="button" className="btn sm" onClick={() => show(undefined)}>
            <Icon name="chevron" size="sm" className="to-left" />
            All apps
          </button>
          {open.kind === "app" && (
            <div>
              <strong>{app === undefined ? scopeLabel(open.scope) : nameOf(app, names)}</strong>
              <div className="small muted code">{app?.package ?? open.scope}</div>
            </div>
          )}
        </div>
        {notices}
        {open.kind === "app" && app === undefined && <p className="small muted">Nothing is saved about this app any more.</p>}
        {app !== undefined && <AppView key={app.scope} app={app} run={run} />}
        {open.kind === "shared" && (
          <KnowledgeSection
            title={pageTitle(open)}
            about={open.about}
            name={open.name}
            page={shared.find((page) => page.about === open.about && page.name === open.name)}
            run={run}
            startEditing={open.editing}
          />
        )}
        {open.kind === "adapter" && <AdapterEditor initial={NEW_ADAPTER} run={run} onClose={() => show(undefined)} />}
      </section>
    );
  }

  return (
    <section className="settings-section" aria-label="Apps">
      {notices}
      {known !== undefined && apps.length === 0 && <p className="small muted">No apps or websites yet. They appear here once an agent has used one.</p>}
      {sorted.length > 0 && (
        <ul className="apps-list">
          {sorted.map((app) => (
            <li key={app.scope}>
              <button type="button" className="apps-row" onClick={() => show({ kind: "app", scope: app.scope })}>
                <span className="apps-letter" aria-hidden="true">
                  {appIcon(app) === undefined ? (
                    nameOf(app, names).charAt(0).toUpperCase()
                  ) : (
                    <Icon name={appIcon(app) === "globe" ? "globe" : "monitor"} size="sm" />
                  )}
                </span>
                <span className="apps-text">
                  <strong>{nameOf(app, names)}</strong>
                  <span className="small muted">{summaryOf(app)}</span>
                </span>
                {app.helper?.waiting !== undefined && <span className="chip apps-waiting">Waits for your OK</span>}
                {app.helper?.allowed?.allowedBy === "yolo" && <span className="chip">Allowed by YOLO</span>}
                <Icon name="chevron" size="sm" className="to-right" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="settings-card">
        <div>
          <h3 className="label">Knowledge for more than one app</h3>
          <p className="small muted">
            Agents get it for every app it fits. You can write here too, and agents can't change your lines. Everything stays on this PC,
            but agents send what they read to their AI provider, so leave out anything private.
          </p>
        </div>
        {shared.length > 0 && (
          <ul className="apps-list">
            {shared.map((page) => (
              <li key={page.file}>
                <button type="button" className="apps-row" onClick={() => show({ kind: "shared", about: page.about, name: page.name, editing: false })}>
                  <span className="apps-text">
                    <strong>{pageTitle(page)}</strong>
                    <span className="small muted">
                      {page.entries.length} saved {page.entries.length === 1 ? "thing" : "things"}
                    </span>
                  </span>
                  <Icon name="chevron" size="sm" className="to-right" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="knowledge-new"
          onSubmit={(event) => {
            event.preventDefault();
            const name = about === "everything" ? "everything" : knowledgeName(newName);
            if (knowledgeFileName(about, name) === undefined) {
              setError("Enter a short name.");
              return;
            }
            show({ kind: "shared", about, name, editing: true });
          }}
        >
          <label>
            <span className="small">Applies to</span>
            <select className="input" value={about} onChange={(event) => setAbout(KNOWLEDGE_SCOPES.find((item) => item === event.target.value) ?? "kind")}>
              {Object.entries(SCOPE_LABELS).map(([scope, label]) => (
                <option key={scope} value={scope}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {about !== "everything" && (
            <label>
              <span className="small">Name</span>
              <input className="input" value={newName} placeholder={NAME_HINTS[about]} onChange={(event) => setNewName(event.target.value)} />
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

      <div className="settings-card">
        <div>
          <h3 className="label">Add an adapter</h3>
          <p className="small muted">An adapter teaches Ghosthands where an app's values are and what can be done. Agents write them for you, and you can import one from a friend.</p>
        </div>
        <div className="confirm-actions">
          <button
            type="button"
            className="btn"
            onClick={() => void run(() => window.ghosthands.importAdapter(), "Imported. Read its notes and rules before an agent uses it.")}
          >
            Import
          </button>
          <button type="button" className="btn" onClick={() => show({ kind: "adapter" })}>
            Write one
          </button>
        </div>
      </div>

      <RecognitionCard />
    </section>
  );
}
