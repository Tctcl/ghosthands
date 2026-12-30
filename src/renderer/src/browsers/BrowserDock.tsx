import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { BrowserTab, OpenBrowser, PageDialog } from "../../../shared/browsers.js";
import type { BrowserKind } from "../../../shared/extension-protocol.js";
import { AgentCursors } from "../AgentCursors";
import { Icon } from "../Icons";
import { PageInput } from "./PageInput";
import "./browsers.css";

/** How often a card checks that nothing covers it. */
const CHECK_MS = 500;

/**
 * Whether the user can really see the page: the window isn't minimised, and nothing lies on top of it except a
 * question to the user, which the agent waits for anyway.
 */
function isSeen(page: HTMLElement): boolean {
  if (document.visibilityState !== "visible") return false;
  const { left, top, width, height } = page.getBoundingClientRect();
  return [0.25, 0.5, 0.75].every((part) => {
    const over = document.elementFromPoint(left + width * part, top + height * part);
    return over !== null && (page.contains(over) || over.closest(".dialog-backdrop") !== null);
  });
}

/** The browsers agents have open, in a corner of the window. An agent can only use one while it can be seen here. */
export function BrowserDock() {
  const [browsers, setBrowsers] = useState<readonly OpenBrowser[]>([]);
  const [large, setLarge] = useState<string>();

  useEffect(() => {
    let active = true;
    const add = (browser: OpenBrowser): void => setBrowsers((list) => [...list.filter((other) => other.id !== browser.id), browser]);
    const stop = window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind === "open") add(event.browser);
      if (event.kind === "changed") setBrowsers((list) => list.map((other) => (other.id === event.browser.id ? event.browser : other)));
      if (event.kind === "closed") setBrowsers((list) => list.filter((other) => other.id !== event.id));
    });
    void window.ghosthands.browsersList().then(
      (list) => {
        if (active) for (const browser of list) add(browser);
      },
      () => undefined,
    );
    return () => {
      active = false;
      stop();
    };
  }, []);

  if (browsers.length === 0) return null;
  return (
    <aside className="browser-dock" aria-label="Browsers agents use">
      {browsers.map((browser) => (
        <BrowserCard
          key={browser.id}
          browser={browser}
          large={large === browser.id}
          onResize={() => setLarge((id) => (id === browser.id ? undefined : browser.id))}
        />
      ))}
    </aside>
  );
}

/** The index an arrow key leads to from a tab, wrapping at both ends. Undefined for other keys. */
export function nextTabIndex(key: string, current: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  if (key === "ArrowRight" || key === "ArrowDown") return current < count - 1 ? current + 1 : 0;
  if (key === "ArrowLeft" || key === "ArrowUp") return current > 0 ? current - 1 : count - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}

/** The tabs of a browser, between its header and its page. The front one is marked. */
function BrowserTabs({ id, name, tabs }: { id: string; name: string; tabs: readonly BrowserTab[] }) {
  const listRef = useRef<HTMLDivElement>(null);
  const front = tabs.findIndex((tab) => tab.front);
  const show = (tab: number): void => window.ghosthands.browserInput(id, { kind: "tab", action: "show", tab });
  const close = (tab: number): void => window.ghosthands.browserInput(id, { kind: "tab", action: "close", tab });
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: number): void => {
    const next = nextTabIndex(event.key, current, tabs.length);
    if (next === undefined) return;
    const target = tabs[next];
    if (target === undefined) return;
    event.preventDefault();
    show(target.id);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div ref={listRef} className="browser-tabs" role="tablist" aria-label={`Tabs of ${name}`}>
      {tabs.map((tab, index) => (
        <div key={tab.id} className="browser-tab" role="presentation">
          <button
            type="button"
            role="tab"
            aria-selected={tab.front}
            tabIndex={index === (front === -1 ? 0 : front) ? 0 : -1}
            title={tab.site}
            onClick={() => show(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className="browser-tab-site">{tab.site}</span>
          </button>
          <button
            type="button"
            className="browser-tab-close"
            aria-label={`Close ${tab.site}`}
            title={`Close ${tab.site}`}
            onClick={() => close(tab.id)}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
      ))}
    </div>
  );
}

const OWN_BROWSER_NAMES: Readonly<Record<BrowserKind, string>> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };

export function BrowserCard({ browser, large, onResize }: { browser: OpenBrowser; large: boolean; onResize: () => void }) {
  if (browser.own !== undefined) return <OwnBrowserCard browser={browser} kind={browser.own} />;
  return <PageBrowserCard browser={browser} large={large} onResize={onResize} />;
}

/** A tab in the user's own browser. It is seen there, so there is no picture, and the user's own window decides what is visible. */
function OwnBrowserCard({ browser, kind }: { browser: OpenBrowser; kind: BrowserKind }) {
  const { id, yours } = browser;
  return (
    <section className="browser-card own" aria-label={`${browser.agentName}, in your ${OWN_BROWSER_NAMES[kind]}`}>
      <header>
        <span className="swatch" style={{ background: `var(--agent-${browser.slot})` }} />
        <span className="label">{browser.agentName}</span>
        <span className="small muted">{`In your ${OWN_BROWSER_NAMES[kind]}`}</span>
        <span className="chip label" role="status">
          {yours === undefined ? `${browser.agentName} has control` : `You have control, ${browser.agentName} waits`}
        </span>
        <button
          type="button"
          className="button compact"
          title={yours === "kept" ? `${browser.agentName} goes on after you hand it back` : "For example to sign in. The agent waits until you hand it back"}
          onClick={() => void window.ghosthands.browserKeep(id, yours !== "kept")}
        >
          {yours === "kept" ? "Hand back" : "Keep control"}
        </button>
        <button
          type="button"
          className="button compact"
          title="Ends it for the agent. A tab you handed over stays open."
          onClick={() => void window.ghosthands.browserClose(id)}
        >
          Close
        </button>
      </header>
    </section>
  );
}

function PageBrowserCard({ browser, large, onResize }: { browser: OpenBrowser; large: boolean; onResize: () => void }) {
  const { id, yours, dialog } = browser;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let last = 0;
    let drawn = 0;
    return window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind !== "picture" || event.id !== id) return;
      last += 1;
      const mine = last;
      void createImageBitmap(new Blob([new Uint8Array(event.data)], { type: "image/jpeg" })).then(
        (picture) => {
          const canvas = canvasRef.current;
          // Pictures can finish out of order.
          if (canvas !== null && mine > drawn) {
            drawn = mine;
            if (canvas.width !== picture.width) canvas.width = picture.width;
            if (canvas.height !== picture.height) canvas.height = picture.height;
            canvas.getContext("2d")?.drawImage(picture, 0, 0);
          }
          picture.close();
        },
        () => undefined,
      );
    });
  }, [id]);

  // An agent stops as soon as nobody can see the page.
  useEffect(() => {
    let told: boolean | undefined;
    const tell = (): void => {
      const seen = pageRef.current !== null && isSeen(pageRef.current);
      if (seen === told) return;
      told = seen;
      void window.ghosthands.browserWatch(id, seen);
    };
    tell();
    const timer = setInterval(tell, CHECK_MS);
    document.addEventListener("visibilitychange", tell);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tell);
      void window.ghosthands.browserWatch(id, false);
    };
  }, [id]);

  return (
    <section className={large ? "browser-card large" : "browser-card"} aria-label={`${browser.name}, used by ${browser.agentName}`}>
      <header>
        <span className="swatch" style={{ background: `var(--agent-${browser.slot})` }} />
        <span className="label">{browser.agentName}</span>
        <span className="small muted">{browser.name}</span>
        {browser.session !== undefined && <span className="chip label">Saved session: {browser.session}</span>}
        <span className="chip label" role="status">
          {yours === undefined ? `${browser.agentName} has control` : `You have control, ${browser.agentName} waits`}
        </span>
        <button
          type="button"
          className="button compact"
          title={yours === "kept" ? `${browser.agentName} goes on after you hand it back` : "For example to sign in. The agent waits until you hand it back"}
          onClick={() => void window.ghosthands.browserKeep(id, yours !== "kept")}
        >
          {yours === "kept" ? "Hand back" : "Keep control"}
        </button>
        <button type="button" className="button compact" onClick={onResize}>
          {large ? "Smaller" : "Larger"}
        </button>
        <button type="button" className="button compact" onClick={() => void window.ghosthands.browserClose(id)}>
          Close
        </button>
      </header>
      {browser.tabs !== undefined && browser.tabs.length > 0 && <BrowserTabs id={id} name={browser.name} tabs={browser.tabs} />}
      <div ref={pageRef} className="browser-page">
        <canvas ref={canvasRef} width={1280} height={800} />
        <PageInput id={id} name={browser.name} canvasRef={canvasRef} />
        <AgentCursors serial={id} canvasRef={canvasRef} />
        {dialog !== undefined && <PageDialogCard key={dialog.id} id={id} dialog={dialog} waiting={yours === undefined ? browser.agentName : undefined} />}
      </div>
    </section>
  );
}

/** A question of the page. The browser draws it outside the page, so its picture doesn't show it. */
function PageDialogCard({ id, dialog, waiting }: { id: string; dialog: PageDialog; waiting: string | undefined }) {
  const [text, setText] = useState("");
  const leaving = dialog.kind === "beforeunload";
  const answer = (accept: boolean): void =>
    window.ghosthands.browserInput(id, { kind: "answer", dialog: dialog.id, accept, ...(accept && dialog.kind === "prompt" ? { text } : {}) });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    answer(true);
  };
  return (
    <form className="browser-dialog" aria-label="The page asks something" onSubmit={submit}>
      <p className="label">{dialog.kind === "alert" ? "The page says" : "The page asks"}</p>
      <p className="body">{leaving ? "Leave this page? What you entered may be lost." : dialog.message}</p>
      {dialog.kind === "prompt" && (
        <input value={text} maxLength={10_000} placeholder={dialog.suggested ?? ""} aria-label="Your answer" onChange={(event) => setText(event.target.value)} />
      )}
      {waiting !== undefined && <p className="small muted">{waiting} can answer this. You can also do it yourself.</p>}
      <div className="browser-dialog-actions">
        <button type="submit" className="button compact primary">
          {leaving ? "Leave" : "OK"}
        </button>
        {dialog.kind !== "alert" && (
          <button type="button" className="button compact" onClick={() => answer(false)}>
            {leaving ? "Stay" : "Cancel"}
          </button>
        )}
      </div>
    </form>
  );
}
