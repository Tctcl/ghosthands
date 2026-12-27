import { useEffect, useRef, useState } from "react";
import type { OpenBrowser } from "../../../shared/browsers.js";
import { AgentCursors } from "../AgentCursors";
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

function BrowserCard({ browser, large, onResize }: { browser: OpenBrowser; large: boolean; onResize: () => void }) {
  const { id } = browser;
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
        <button type="button" className="button compact" onClick={onResize}>
          {large ? "Smaller" : "Larger"}
        </button>
        <button type="button" className="button compact" onClick={() => void window.ghosthands.browserClose(id)}>
          Close
        </button>
      </header>
      <div ref={pageRef} className="browser-page">
        <canvas ref={canvasRef} width={1280} height={800} />
        <AgentCursors serial={id} canvasRef={canvasRef} />
      </div>
    </section>
  );
}
