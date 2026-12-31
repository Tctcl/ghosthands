import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { OpenApp } from "../../../../shared/desktops.js";
import { AgentCursors } from "../../AgentCursors";
import { kindIcon } from "../../deviceKind";
import { Icon } from "../../Icons";
import type { Surface, SurfacePanel, SurfaceProps } from "../contract";
import { PictureStage } from "../picture/Picture";
import { useSeenWatch } from "../picture/seen";
import "./appSurface.css";

/** How often the panel checks that the picture is still being updated. */
const CHECK_MS = 500;
/** The main process sends a picture every 400 ms while the window is not minimised. */
const STALE_MS = 1500;

const APP_NOTE = "Use the app itself. The agent lets go when you do.";
const APP_CLOSING = "The agent stops here. The app stays open.";

export const watchApp = (id: string, shown: boolean): Promise<void> => window.ghosthands.appWatch(id, shown);

/** The plain message before the first picture, or while the app's window is minimised. */
export function appPlaceholder(hasPicture: boolean, stale: boolean): string | undefined {
  if (!hasPicture) return "Waiting for the app's window.";
  if (stale) return "The app's window is minimised. Open it to see it here.";
  return undefined;
}

/** The app with this id, as it is right now, or undefined before the list arrives or after it closed. */
function useOpenApp(id: string): OpenApp | undefined {
  const [app, setApp] = useState<OpenApp>();
  useEffect(() => {
    let active = true;
    let closed = false;
    const stop = window.ghosthands.onAppsEvent((event) => {
      if ((event.kind === "open" || event.kind === "changed") && event.app.id === id) setApp(event.app);
      if (event.kind === "closed" && event.id === id) {
        closed = true;
        setApp(undefined);
      }
    });
    void window.ghosthands.appsList().then(
      (list) => {
        if (!active || closed) return;
        const found = list.find((item) => item.id === id);
        if (found !== undefined) setApp(found);
      },
      () => undefined,
    );
    return () => {
      active = false;
      stop();
    };
  }, [id]);
  return app;
}

/** An app's picture, its agent cursors, its waiting or minimised message, and whether a window sees it. */
export function AppPicture({ id }: { readonly id: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [hasPicture, setHasPicture] = useState(false);
  const [stale, setStale] = useState(false);
  const lastPicture = useRef(0);
  const subscribe = useCallback(
    (onPicture: (data: Uint8Array) => void) =>
      window.ghosthands.onAppsEvent((event) => {
        if (event.kind === "picture" && event.id === id) onPicture(event.data);
      }),
    [id],
  );
  const onPicture = useCallback(() => {
    lastPicture.current = Date.now();
    setHasPicture(true);
    setStale((previous) => (previous ? false : previous));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const next = lastPicture.current > 0 && Date.now() - lastPicture.current > STALE_MS;
      setStale((previous) => (previous === next ? previous : next));
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  useSeenWatch(frameRef, id, watchApp);

  const message = appPlaceholder(hasPicture, stale);
  return (
    <PictureStage canvasRef={canvasRef} frameRef={frameRef} subscribe={subscribe} onPicture={onPicture}>
      <AgentCursors serial={id} canvasRef={canvasRef} />
      {message !== undefined && (
        <div className="surface-message picture-message">
          <p className="small muted">{message}</p>
        </div>
      )}
    </PictureStage>
  );
}

function AppBody({ app }: { app: OpenApp }) {
  return (
    <div className="app-surface">
      <AppPicture id={app.id} />
      <p className="small muted app-note">{APP_NOTE}</p>
    </div>
  );
}

/** Everything the panel frame needs for an app, from the app as it is now. */
export function appPanel(app: OpenApp, body: ReactNode, close: () => void): SurfacePanel {
  return {
    title: app.name,
    ...(app.title === "" ? {} : { subtitle: app.title }),
    icon: <Icon name={kindIcon("app")} size="sm" />,
    status: { kind: "live" },
    control: {
      agent: { name: app.agentName, slot: app.slot },
      by: "agent",
      agentsAllowed: true,
    },
    body,
    closing: APP_CLOSING,
    onClose: close,
  };
}

function usePanel({ screen }: SurfaceProps): SurfacePanel {
  const app = useOpenApp(screen.deviceKey);
  const id = screen.deviceKey;
  if (app === undefined) {
    const body = (
      <div className="surface-message">
        <p className="body">This app is not open.</p>
        <p className="small muted">Close this panel, or wait until an agent uses an app again.</p>
      </div>
    );
    return {
      title: screen.title,
      icon: <Icon name={kindIcon("app")} size="sm" />,
      status: { kind: "idle", label: "Not open" },
      control: { by: "nobody", agentsAllowed: false },
      body,
      closing: APP_CLOSING,
      onClose: () => void window.ghosthands.appClose(id),
    };
  }
  return appPanel(app, <AppBody app={app} />, () => void window.ghosthands.appClose(app.id));
}

/** An app on this computer that an agent uses, for watching only. */
const APP_ASPECT = 1280 / 800;
const APP_HEADER_HEIGHT = 42;

export const appSurface: Surface = {
  kinds: ["app"],
  size: () => ({ w: 3, h: 2 }),
  contentAspect: () => APP_ASPECT,
  chromeHeight: () => APP_HEADER_HEIGHT,
  saved: false,
  usePanel,
};
