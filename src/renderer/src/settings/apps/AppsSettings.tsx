import { useCallback, useEffect, useRef, useState } from "react";
import type { AdapterSummary, MapSummary } from "../../../../shared/adapters/state.js";
import { appName, type AppNames } from "../../../../shared/app-names.js";
import { gamePackageSchema } from "../../../../shared/games.js";
import { knowledgeFileName, knowledgeName, pageTitle, type KnowledgeFile, type KnowledgeScope } from "../../../../shared/knowledge.js";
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
  | { readonly kind: "shared"; readonly about: SharedScope; readonly name: string; readonly editing: boolean }
  | { readonly kind: "adapter" };

type SharedScope = "kind" | "company" | "maker" | "everything";
export type AppsFilter = "all" | ScopeKind;

const SHARED_SCOPE_LABELS: Readonly<Record<SharedScope, string>> = {
  kind: "A kind of app, website or program",
  company: "Apps and websites by a company",
  maker: "Phones by a maker",
  everything: "Everything",
};
const NAME_HINTS: Readonly<Record<SharedScope, string>> = { kind: "chess", company: "supercell", maker: "google", everything: "" };
const SHARED_SCOPES = Object.keys(SHARED_SCOPE_LABELS) as readonly SharedScope[];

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

function scopeKeyOfHelper(helper: WrittenHelper): { readonly scope: string; readonly kind: ScopeKind; readonly package?: string } {
  const raw = helper.scope ?? (helper.package === undefined ? "" : `android:${helper.package}`);
  const parsed = parseScope(raw);
  if (parsed === undefined) {
    return { scope: raw, kind: "android", ...(helper.package === undefined ? {} : { package: helper.package }) };
  }
  return {
    scope: `${parsed.kind}:${parsed.target}`,
    kind: parsed.kind,
    ...(parsed.kind === "android" ? { package: helper.package ?? parsed.target } : {}),
  };
}

export function appsOf({ adapters, maps, helpers, pages }: Known): AppEntry[] {
  interface Draft {
    readonly scope: string;
    readonly kind: ScopeKind;
    package?: string;
    helper?: WrittenHelper;
    page?: KnowledgeFile;
  }
  const entries = new Map<string, Draft>();
  const ensure = (scope: string, kind: ScopeKind, packageName?: string): Draft => {
    const found = entries.get(scope);
    if (found !== undefined) {
      if (found.package === undefined && packageName !== undefined) found.package = packageName;
      return found;
    }
    const draft: Draft = { scope, kind, ...(packageName === undefined ? {} : { package: packageName }) };
    entries.set(scope, draft);
    return draft;
  };
  for (const adapter of adapters) ensure(`android:${adapter.package}`, "android", adapter.package);
  for (const map of maps) ensure(`android:${map.package}`, "android", map.package);
  for (const helper of helpers) {
    const found = scopeKeyOfHelper(helper);
    ensure(found.scope, found.kind, found.package).helper = helper;
  }
  for (const page of pages) {
    if (page.about === "app") {
      const draft = ensure(`android:${page.name}`, "android", page.name);
      draft.page = page;
    } else if (page.about === "web") {
      const draft = ensure(`web:${page.name}`, "web");
      draft.page = page;
    } else if (page.about === "desktop") {
      const draft = ensure(`desktop:${page.name}`, "desktop");
      draft.page = page;
    }
  }
  return [...entries.values()].map((draft): AppEntry => ({
    scope: draft.scope,
    kind: draft.kind,
    ...(draft.package === undefined ? {} : { package: draft.package }),
    adapter: draft.kind === "android" && draft.package !== undefined ? adapters.find((item) => item.package === draft.package) : undefined,
    map: draft.kind === "android" && draft.package !== undefined ? maps.find((item) => item.package === draft.package) : undefined,
    helper: draft.helper,
    page: draft.page,
  }));
}

export function filterApps(apps: readonly AppEntry[], query: string, kind: AppsFilter, names: AppNames): AppEntry[] {
  const wanted = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (kind !== "all" && app.kind !== kind) return false;
    if (wanted === "") return true;
    const pageText = [
      ...(app.page?.entries.map((entry) => entry.text) ?? []),
      ...(app.page?.kinds ?? []),
      ...(app.page?.companies ?? []),
    ];
    return [nameOf(app, names), app.scope, app.package ?? "", ...pageText].join(" ").toLowerCase().includes(wanted);
  });
}

/** Search and filter show once there are more than 10 apps, websites and programs. */
export function needsAppsFilter(count: number): boolean {
  return count > 10;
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

/** The icon for every entry in the list, including Android apps. */
export function entryIcon(app: AppEntry): "phone" | "globe" | "monitor" {
  return app.kind === "web" ? "globe" : app.kind === "desktop" ? "monitor" : "phone";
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
  const about: KnowledgeScope = app.kind === "android" ? "app" : app.kind;
  const name = app.kind === "android" ? app.package : scopeLabel(app.scope);
  return (
    <>
      {app.helper !== undefined && <HelperSection helper={app.helper} run={run} />}
      {app.adapter !== undefined && <AdapterSection adapter={app.adapter} run={run} />}
      {name !== undefined && <KnowledgeSection title="What agents learned" about={about} name={name} page={app.page} run={run} />}
      {app.map !== undefined && <WaysSection map={app.map} run={run} />}
    </>
  );
}

/** Everything Ghosthands knows about each app, website and program: what it reads, what agents learned and which helpers may run. */
export function AppsSettings({
  onDetailChange,
}: {
  readonly onDetailChange?: ((open: boolean) => void) | undefined;
} = {}) {
  const [known, setKnown] = useState<Known>();
  const [open, setOpen] = useState<Open>();
  const [about, setAbout] = useState<SharedScope>("kind");
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AppsFilter>("all");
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
  useEffect(() => {
    onDetailChange?.(open !== undefined);
  }, [open, onDetailChange]);
  useEffect(
    () => () => {
      onDetailChange?.(false);
    },
    [onDetailChange],
  );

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
  const filtersNeeded = needsAppsFilter(apps.length);
  const visible = filtersNeeded ? filterApps(sorted, query, filter, names) : sorted;
  const shared = (known?.pages ?? []).flatMap((page) => {
    const pageAbout = page.about;
    return pageAbout === "kind" || pageAbout === "company" || pageAbout === "maker" || pageAbout === "everything"
      ? [{ page, about: pageAbout }]
      : [];
  });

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
      <section className="settings-section apps-detail" aria-label="App, website or program">
        <div className="apps-back-row">
          <button ref={back} type="button" className="btn sm" onClick={() => show(undefined)}>
            <Icon name="chevron" size="sm" className="to-left" />
            All apps and websites
          </button>
        </div>
        {open.kind === "app" && (
          <header className="apps-detail-head">
            <span className="apps-letter apps-detail-icon" aria-hidden="true">
              <Icon name={app === undefined ? "phone" : entryIcon(app)} size="sm" />
            </span>
            <div className="apps-detail-copy">
              <h2 className="apps-detail-title">{app === undefined ? scopeLabel(open.scope) : nameOf(app, names)}</h2>
              <div className="small muted code">{app?.package ?? open.scope}</div>
            </div>
          </header>
        )}
        {notices}
        {open.kind === "app" && app === undefined && <p className="small muted">Nothing is saved about this app, website or program any more.</p>}
        {app !== undefined && <AppView key={app.scope} app={app} run={run} />}
        {open.kind === "shared" && (
          <KnowledgeSection
            title={pageTitle(open)}
            about={open.about}
            name={open.name}
            page={shared.find(({ page, about: pageAbout }) => pageAbout === open.about && page.name === open.name)?.page}
            run={run}
            startEditing={open.editing}
          />
        )}
        {open.kind === "adapter" && <AdapterEditor initial={NEW_ADAPTER} run={run} onClose={() => show(undefined)} />}
      </section>
    );
  }

  return (
    <section className="settings-section" aria-label="Apps and websites">
      {notices}
      {known !== undefined && apps.length === 0 && (
        <p className="small muted">No apps, websites or programs yet. They appear here once an agent has used one.</p>
      )}
      {filtersNeeded && (
        <div className="knowledge-new">
          <label>
            <span className="small">Search</span>
            <input
              className="input"
              type="search"
              value={query}
              placeholder="Name or what is known"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label>
            <span className="small">Show</span>
            <select className="input" value={filter} onChange={(event) => setFilter(event.target.value as AppsFilter)}>
              <option value="all">Apps, websites and programs</option>
              <option value="android">Apps</option>
              <option value="web">Websites</option>
              <option value="desktop">Programs</option>
            </select>
          </label>
        </div>
      )}
      {visible.length > 0 && (
        <ul className="apps-list">
          {visible.map((app) => (
            <li key={app.scope}>
              <button type="button" className="apps-row" onClick={() => show({ kind: "app", scope: app.scope })}>
                <span className="apps-letter" aria-hidden="true">
                  <Icon name={entryIcon(app)} size="sm" />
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
      {filtersNeeded && visible.length === 0 && <p className="small muted">No match.</p>}

      <div className="settings-card">
        <div>
          <h3 className="label">Knowledge for more than one app</h3>
          <p className="small muted">
            Agents get it for every app, website or program it fits. You can write here too, and agents can't change your lines. Everything
            stays on this PC, but agents send what they read to their AI provider, so leave out anything private.
          </p>
        </div>
        {shared.length > 0 && (
          <ul className="apps-list">
            {shared.map(({ page, about: pageAbout }) => (
              <li key={page.file}>
                <button type="button" className="apps-row" onClick={() => show({ kind: "shared", about: pageAbout, name: page.name, editing: false })}>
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
            <select className="input" value={about} onChange={(event) => setAbout(SHARED_SCOPES.find((item) => item === event.target.value) ?? "kind")}>
              {SHARED_SCOPES.map((scope) => (
                <option key={scope} value={scope}>
                  {SHARED_SCOPE_LABELS[scope]}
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
