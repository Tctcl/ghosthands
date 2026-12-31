import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { ActivityEntry, AgentsState, PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { withAppNames } from "../../shared/app-names.js";
import type { OpenBrowser } from "../../shared/browsers.js";
import type { Device } from "../../shared/devices.js";
import { Icon } from "./Icons";
import { INITIAL_LIVE_MODEL, closedLiveText, EMPTY_LIVE_TEXT, isAboutStage, liveDeviceTitle, liveReducer } from "./liveModel";
import { PermissionDialog } from "./PermissionDialog";
import { ScreenView } from "./ScreenView";
import { AppPicture, appPlaceholder } from "./surfaces/app/appSurface";
import { BROWSER_WAITING, BrowserPicture, OwnBrowserBody } from "./surfaces/browser/browserSurface";
import { readableAction } from "./timeline";
import { useAppNames } from "./useAppNames";

function LiveBrowser({ browser }: { browser: OpenBrowser }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [hasPicture, setHasPicture] = useState(false);
  if (browser.own !== undefined) {
    return (
      <div className="live-device live-own">
        <OwnBrowserBody kind={browser.own} />
      </div>
    );
  }
  return (
    <div className="live-device live-device-browser">
      <BrowserPicture id={browser.id} canvasRef={canvasRef} frameRef={frameRef} onPicture={() => setHasPicture(true)}>
        {!hasPicture && (
          <div className="surface-message picture-message">
            <p className="small muted">{BROWSER_WAITING}</p>
          </div>
        )}
      </BrowserPicture>
    </div>
  );
}

function LiveApp({ id }: { id: string }) {
  return (
    <div className="live-device live-device-app">
      <AppPicture id={id} />
    </div>
  );
}

/**
 * The small window for watching an agent work without the full app: the screen of whichever device it uses now,
 * what it does, pause, and the way into the full app. It takes no input for the device.
 */
export function LiveView() {
  const [state, setState] = useState<AgentsState>();
  const [model, dispatch] = useReducer(liveReducer, INITIAL_LIVE_MODEL);
  const [entry, setEntry] = useState<ActivityEntry>();
  const [prompts, setPrompts] = useState<readonly PermissionPrompt[]>([]);
  const [devices, setDevices] = useState<readonly Device[]>([]);
  const names = useAppNames();

  useEffect(() => {
    document.title = "Ghosthands live view";
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      switch (event.kind) {
        case "state":
          setState(event.state);
          break;
        case "activity":
          setEntry(event.entry);
          break;
        case "permission":
          setPrompts((list) => [...list, event.prompt]);
          break;
        case "permissionDone":
          setPrompts((list) => list.filter((prompt) => prompt.id !== event.id));
          break;
        // Only once an agent may use the device. Asking alone must not start its screen.
        case "openScreen":
        case "action":
        case "closeScreen":
          dispatch({ kind: "agents", event });
          break;
        default:
          break;
      }
    });
    const stopBrowsers = window.ghosthands.onBrowsersEvent((event) => dispatch({ kind: "browsers", event }));
    const stopApps = window.ghosthands.onAppsEvent((event) => dispatch({ kind: "apps", event }));
    void window.ghosthands.browsersList().then(
      (list) => dispatch({ kind: "browserList", list }),
      () => undefined,
    );
    void window.ghosthands.appsList().then(
      (list) => dispatch({ kind: "appList", list }),
      () => undefined,
    );
    void window.ghosthands.agentsState().then(setState);
    return () => {
      unsubscribe();
      stopBrowsers();
      stopApps();
    };
  }, []);

  const phoneSerial = model.stage?.kind === "phone" ? model.stage.serial : undefined;
  useEffect(() => {
    if (phoneSerial === undefined) return;
    void window.ghosthands.listDevices().then(
      (result) => {
        if (result.ok) setDevices(result.devices);
      },
      () => undefined,
    );
  }, [phoneSerial]);

  const browserId = model.stage?.kind === "browser" ? model.stage.id : undefined;
  useEffect(() => {
    if (browserId === undefined) return;
    void window.ghosthands.browsersList().then(
      (list) => dispatch({ kind: "browserList", list }),
      () => undefined,
    );
  }, [browserId]);

  const appId = model.stage?.kind === "app" ? model.stage.id : undefined;
  useEffect(() => {
    if (appId === undefined) return;
    void window.ghosthands.appsList().then(
      (list) => dispatch({ kind: "appList", list }),
      () => undefined,
    );
  }, [appId]);

  const named = liveDeviceTitle(model.stage, { devices, browsers: model.browsers, apps: model.apps });
  const name = named.title;
  const paused = state?.paused === true;
  const prompt = prompts[0];
  const answer = (id: string, reply: PermissionAnswer): void => {
    window.ghosthands.answerPermission(id, reply);
    setPrompts((list) => list.filter((item) => item.id !== id));
  };

  const stage = model.stage;
  const browser = stage?.kind === "browser" ? model.browsers.find((item) => item.id === stage.id) : undefined;
  const app = stage?.kind === "app" ? model.apps.find((item) => item.id === stage.id) : undefined;

  let content: ReactNode;
  if (stage === undefined) {
    content = (
      <p className="small muted live-message-text">{model.closed === undefined ? EMPTY_LIVE_TEXT : closedLiveText(model.closed)}</p>
    );
  } else if (stage.kind === "phone") {
    content = (
      <div className="live-device live-device-phone">
        <ScreenView
          key={`${stage.serial} ${stage.display}`}
          serial={stage.serial}
          display={stage.display}
          name={name}
          keepSessionOnUnmount
        />
      </div>
    );
  } else if (stage.kind === "browser") {
    content =
      browser !== undefined ? (
        <LiveBrowser key={browser.id} browser={browser} />
      ) : (
        <div className="live-device live-device-browser">
          <p className="small muted live-message-text">{BROWSER_WAITING}</p>
        </div>
      );
  } else {
    content =
      app !== undefined ? (
        <LiveApp key={app.id} id={app.id} />
      ) : (
        <div className="live-device live-device-app">
          <p className="small muted live-message-text">{appPlaceholder(false, false)}</p>
        </div>
      );
  }

  return (
    <div className="live-shell">
      <header className="live-head">
        <span className="live-name" title={named.tooltip}>
          {name}
        </span>
        <button type="button" className="icon-btn sm" aria-label="Pause agents and close" title="Pause agents and close" onClick={() => void window.ghosthands.closeLiveView()}>
          <Icon name="x" size="sm" />
        </button>
      </header>
      <main className="live-stage" aria-label={`Screen of ${name}`} inert>
        {content}
      </main>
      <footer className="live-foot">
        <p className="live-now small" role="status">
          {paused ? (
            <span>All agents are paused.</span>
          ) : entry === undefined ? (
            <span>Waiting for the agent's first step.</span>
          ) : (
            <>
              <span className="code" style={{ color: `var(--agent-${entry.slot})` }}>
                {entry.agentName}
              </span>
              <span>{isAboutStage(entry, stage) ? withAppNames(readableAction(entry), names) : "is working here."}</span>
            </>
          )}
        </p>
        <div className="live-actions">
          <button type="button" className={paused ? "btn sm primary" : "btn sm"} aria-pressed={paused} onClick={() => void window.ghosthands.setPaused(!paused)}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="btn sm" onClick={() => void window.ghosthands.openFullApp()}>
            Open full app
          </button>
        </div>
      </footer>
      {prompt !== undefined && <PermissionDialog prompt={prompt} onAnswer={(reply) => answer(prompt.id, reply)} />}
    </div>
  );
}
