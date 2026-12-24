import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { App } from "./App";
import { ErpHealthProvider } from "./context/ErpHealthContext";
import { PrivacyProvider } from "./context/PrivacyContext";
import { filterVercelAnalyticsEvent, isAdminPath } from "./lib/telemetry";
import "./index.css";

const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((m) => ({ default: m.AdminPage }))
);

const onAdminRoute = isAdminPath();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {onAdminRoute ? (
      <Suspense
        fallback={
          <div className="min-h-screen bg-canvas text-ink-secondary flex items-center justify-center font-mono text-xs">
            Loading...
          </div>
        }
      >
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
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
