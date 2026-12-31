import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { BrowserTab, OpenBrowser, PageDialog } from "../../../../shared/browsers.js";
import type { BrowserKind } from "../../../../shared/extension-protocol.js";
import { AgentCursors } from "../../AgentCursors";
import { browserLabel } from "../../browserLabel";
import { kindIcon } from "../../deviceKind";
import { Icon } from "../../Icons";
import { PageInput } from "../../browsers/PageInput";
import type { Surface, SurfacePanel, SurfaceProps } from "../contract";
import { PictureStage } from "../picture/Picture";
import { useSeenWatch } from "../picture/seen";
import "./browserSurface.css";

const OWN_BROWSER_NAMES: Readonly<Record<BrowserKind, string>> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };

/** The name the user knows a browser by. */
export function ownBrowserName(kind: BrowserKind): string {
  return OWN_BROWSER_NAMES[kind];
}

export const watchBrowser = (id: string, shown: boolean): Promise<void> => window.ghosthands.browserWatch(id, shown);

/** What the page panel says before its first picture. */
export const BROWSER_WAITING = "Waiting for the page.";

/** Every browser open right now, so panel names and tab rows stay current. */
function useOpenBrowsers(): readonly OpenBrowser[] {
  const [browsers, setBrowsers] = useState<ReadonlyMap<string, OpenBrowser>>(new Map());
  useEffect(() => {
    let active = true;
    const stop = window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind === "open" || event.kind === "changed") {
        setBrowsers((current) => new Map(current).set(event.browser.id, event.browser));
      } else if (event.kind === "closed") {
        setBrowsers((current) => {
          if (!current.has(event.id)) return current;
          const next = new Map(current);
          next.delete(event.id);
          return next;
        });
      }
    });
    void window.ghosthands.browsersList().then(
      (list) => {
        if (!active) return;
        setBrowsers(new Map(list.map((browser) => [browser.id, browser])));
      },
      () => undefined,
    );
    return () => {
      active = false;
      stop();
    };
  }, []);
  return [...browsers.values()];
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

/** The tabs of a browser, between the panel's header and its page. The front one is marked. */
export function BrowserTabs({ id, name, tabs }: { id: string; name: string; tabs: readonly BrowserTab[] }) {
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

/** A tab in the user's own browser. It is seen there, so there is no picture here. */
export function OwnBrowserBody({ kind }: { kind: BrowserKind }) {
  return (
    <div className="surface-message browser-own-body">
      <p className="body">{`This tab is in your own ${ownBrowserName(kind)} and is seen there.`}</p>
    </div>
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

/** The tabs worth a row: none for a single tab or for a browser that didn't say. */
export function visibleTabs(browser: Pick<OpenBrowser, "tabs">): readonly BrowserTab[] {
  return browser.tabs !== undefined && browser.tabs.length > 1 ? browser.tabs : [];
}

/** The page picture, its agent cursors and whether a window sees it. Input and overlays go inside. */
export function BrowserPicture({
  id,
  canvasRef,
  frameRef,
  onPicture,
  children,
}: {
  readonly id: string;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly frameRef: RefObject<HTMLDivElement | null>;
  readonly onPicture?: () => void;
  readonly children?: ReactNode;
}) {
  const subscribe = useCallback(
    (onPictureData: (data: Uint8Array) => void) =>
      window.ghosthands.onBrowsersEvent((event) => {
        if (event.kind === "picture" && event.id === id) onPictureData(event.data);
      }),
    [id],
  );
  useSeenWatch(frameRef, id, watchBrowser);
  return (
    <PictureStage
      canvasRef={canvasRef}
      frameRef={frameRef}
      subscribe={subscribe}
      {...(onPicture === undefined ? {} : { onPicture })}
    >
      <AgentCursors serial={id} canvasRef={canvasRef} />
      {children}
    </PictureStage>
  );
}

function PageBrowserBody({ browser }: { browser: OpenBrowser }) {
  const { id, yours, dialog } = browser;
  const label = browserLabel(browser, [browser]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [hasPicture, setHasPicture] = useState(false);
  const tabs = visibleTabs(browser);

  return (
    <div className="browser-surface">
      {tabs.length > 0 && <BrowserTabs id={id} name={label.display} tabs={tabs} />}
      <BrowserPicture id={id} canvasRef={canvasRef} frameRef={pageRef} onPicture={() => setHasPicture(true)}>
        <PageInput id={id} name={label.display} canvasRef={canvasRef} />
        {!hasPicture && (
          <div className="surface-message picture-message">
            <p className="small muted">{BROWSER_WAITING}</p>
          </div>
        )}
        {dialog !== undefined && (
          <PageDialogCard key={dialog.id} id={id} dialog={dialog} waiting={yours === undefined ? browser.agentName : undefined} />
        )}
      </BrowserPicture>
    </div>
  );
}

/** Everything the panel frame needs for a browser, from the browser as it is now. */
export function browserPanel(
  browser: OpenBrowser,
  body: ReactNode,
  close: () => void,
  allBrowsers: readonly OpenBrowser[] = [browser],
): SurfacePanel {
  const ownName = browser.own === undefined ? undefined : ownBrowserName(browser.own);
  const label = browserLabel(browser, allBrowsers);
  const subtitle = ownName === undefined ? undefined : `In your ${ownName}`;
  return {
    title: label.display,
    titleTooltip: label.tooltip,
    ...(subtitle === undefined || subtitle === "" ? {} : { subtitle }),
    icon: <Icon name={kindIcon("browser")} size="sm" />,
    status: { kind: "live" },
    control: {
      agent: { name: browser.agentName, slot: browser.slot },
      by: browser.yours === undefined ? "agent" : "you",
      agentsAllowed: browser.yours === undefined,
      onAgentsAllowed: (allowed) => {
        void window.ghosthands.browserKeep(browser.id, !allowed);
      },
    },
    ...(browser.session === undefined ? {} : { chips: [{ id: "session", text: `Saved session: ${browser.session}` }] }),
    body,
    closing: "Ends it for the agent. A tab you handed over stays open.",
    onClose: close,
  };
}

function usePanel({ screen }: SurfaceProps): SurfacePanel {
  const browsers = useOpenBrowsers();
  const id = screen.deviceKey;
  const browser = browsers.find((item) => item.id === id);
  const close = (): void => void window.ghosthands.browserClose(id);
  if (browser === undefined) {
    const body = (
      <div className="surface-message browser-own-body">
        <p className="body">This browser is not open.</p>
        <p className="small muted">Close this panel, or wait until an agent opens one.</p>
      </div>
    );
    return {
      title: screen.title,
      icon: <Icon name={kindIcon("browser")} size="sm" />,
      status: { kind: "idle", label: "Not open" },
      control: { by: "nobody", agentsAllowed: false },
      body,
      closing: "Ends it for the agent. A tab you handed over stays open.",
      onClose: close,
    };
  }
  const body = browser.own !== undefined ? <OwnBrowserBody kind={browser.own} /> : <PageBrowserBody browser={browser} />;
  return browserPanel(browser, body, () => void window.ghosthands.browserClose(browser.id), browsers);
}

/** Browsers an agent uses, in the user's own browser or a browser Ghosthands started. */
const PAGE_ASPECT = 1280 / 800;
const PANEL_HEADER_HEIGHT = 42;

export const browserSurface: Surface = {
  kinds: ["browser", "own-browser"],
  size: (screen) => (screen.kind === "own-browser" ? { w: 2, h: 1 } : { w: 3, h: 2 }),
  contentAspect: (screen) => (screen.kind === "browser" ? PAGE_ASPECT : undefined),
  chromeHeight: () => PANEL_HEADER_HEIGHT,
  saved: false,
  usePanel,
};
