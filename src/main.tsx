import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { ErpHealthProvider } from "./context/ErpHealthContext";
import { PrivacyProvider } from "./context/PrivacyContext";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErpHealthProvider>
      <PrivacyProvider>
        <App />
      </PrivacyProvider>
    </ErpHealthProvider>
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
