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
import { loadLayout, storedTheme } from "./layout";
import { PopoutStage } from "./PopoutStage";

const params = new URLSearchParams(window.location.search);
const popoutSerial = params.get("popout") === "1" ? params.get("serial") : null;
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
createRoot(root).render(
  <StrictMode>
    {popoutSerial !== null && popoutSerial !== "" ? (
      <PopoutStage serial={popoutSerial} display={popoutDisplay} />
    ) : (
      <App />
    )}
  </StrictMode>,
);
