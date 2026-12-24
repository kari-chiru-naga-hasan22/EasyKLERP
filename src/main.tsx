import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ErpHealthProvider } from "./context/ErpHealthContext";
import { PrivacyProvider } from "./context/PrivacyContext";
import { filterVercelAnalyticsEvent, isAdminPath } from "./lib/telemetry";
import { applyStudioAccent, getSavedStudioAccent } from "./lib/themes";
import "./index.css";

const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((m) => ({ default: m.AdminPage }))
);

// Before the first paint, so the page does not change colour while it opens
applyStudioAccent(getSavedStudioAccent(), document.documentElement.dataset.theme === "light" ? "light" : "dark");

const onAdminRoute = isAdminPath();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary fullScreen>
      {onAdminRoute ? (
        <Suspense fallback={null}>
          <AdminPage />
        </Suspense>
      ) : (
        <ErpHealthProvider>
          <PrivacyProvider>
            <App />
            <Analytics beforeSend={filterVercelAnalyticsEvent} />
          </PrivacyProvider>
        </ErpHealthProvider>
      )}
    </ErrorBoundary>
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  } else {
    // Saved pages would hide code changes while developing
    void navigator.serviceWorker.getRegistrations().then((all) => all.forEach((r) => r.unregister()));
  }
}
