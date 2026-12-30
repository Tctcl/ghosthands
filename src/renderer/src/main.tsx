import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/shell.css";
import "./styles/onboarding.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AskWindow } from "./AskWindow";
import { loadLayout, storedTheme } from "./layout";
import { LiveView } from "./LiveView";
import { PopoutStage } from "./PopoutStage";
import { DiagnosticsHost } from "./diagnostics/DiagnosticsHost";
import { ErrorBoundary } from "./diagnostics/ErrorBoundary";
import { installGlobalErrorHandlers } from "./diagnostics/report";

const params = new URLSearchParams(window.location.search);
const popoutSerial = params.get("popout") === "1" ? params.get("serial") : null;
const live = params.get("live") === "1";
const asks = params.get("ask") === "1";
const popoutDisplay = params.get("display") ?? "main";

try {
  const prefersLight =
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches;
  const saved = loadLayout(window.localStorage);
  document.documentElement.dataset.theme = storedTheme(window.localStorage, prefersLight);
  if (saved.motion === "reduced") document.documentElement.dataset.motion = "reduced";
} catch {
  // Keep the default theme if storage is unavailable.
}

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Missing #root element");
}
installGlobalErrorHandlers();
const popout = popoutSerial !== null && popoutSerial !== "";
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      {asks ? (
        <AskWindow />
      ) : live ? (
        <LiveView />
      ) : popoutSerial !== null && popoutSerial !== "" ? (
        <PopoutStage serial={popoutSerial} display={popoutDisplay} />
      ) : (
        <App />
      )}
    </ErrorBoundary>
    <DiagnosticsHost showStartupNotice={!popout && !live && !asks} />
  </StrictMode>,
);
