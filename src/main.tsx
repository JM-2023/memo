import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { version as appVersion } from "../package.json";
import App from "./App";
import { TipProvider } from "./components/Tip";
import { LanguageProvider } from "./lib/i18n";
import "./styles/app.css";

import { dropForeignWorker, registerAppShell } from "./lib/appShell";
import { DEMO_MODE, startDemoSandbox } from "./lib/demo";

document.documentElement.dataset.appVersion = appVersion;

function render() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <LanguageProvider>
        <TipProvider>
          <App />
        </TipProvider>
      </LanguageProvider>
    </StrictMode>
  );
}

if (DEMO_MODE) {
  // The demo's API lives in a service worker: nothing may be fetched first.
  startDemoSandbox().then(render, (error: unknown) => {
    const root = document.getElementById("root")!;
    root.textContent = error instanceof Error ? error.message : "The demo could not start in this browser.";
    root.style.cssText = "padding:24px;font:15px/1.5 system-ui,sans-serif";
  });
} else {
  void dropForeignWorker().then((dropped) => {
    if (dropped) {
      window.location.reload();
      return;
    }
    render();
    // Only a deployed build has the worker (scripts/build-sw.mjs). One made
    // with VITE_OFFLINE=0 retires it instead (sw/retire.ts).
    if (import.meta.env.PROD && import.meta.env.VITE_OFFLINE !== "0") registerAppShell();
  });
}
