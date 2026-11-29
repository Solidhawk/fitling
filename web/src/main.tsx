import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { core } from "./core/useCore";
import { language } from "./i18n";
import { installGuide, standalone, thisDevice } from "./install";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import "./generated/colors.css";
import "./styles.css";

document.documentElement.lang = language();

// The rules come down at once, while the welcome screen is read and the password typed, so the first sign-in does not
// wait for them (UNFORGET A14). The app on the home screen opens without a connection (phase 7); its worker starts once
// the rules are in the browser's cache, and keeps that copy instead of downloading 4 MB again. Not in the dev server,
// where every change must show. In the browser of an iPhone or iPad nothing comes down: it only shows the way to the
// home screen, and the app there keeps its own storage (UNFORGET S63). On Android the app shares this browser's.
const ahead = !installGuide(thisDevice())?.startsWith("ios");
const rules = ahead ? core().catch(() => undefined) : undefined;
if (import.meta.env.PROD && "serviceWorker" in navigator && rules) {
  void rules.then(() =>
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined),
  );
}
// The app puts each screen at its place itself (scrollPerDepth.ts): the browser would also restore the place of an entry
// it passes on its way back, one that leads nowhere (historyStack.ts) or the welcome screen's (UNFORGET S40).
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
// On the home screen the browser keeps what the app stores (photos, what waits to be sent) when space runs low.
if (standalone()) navigator.storage?.persist?.().catch(() => false);

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
