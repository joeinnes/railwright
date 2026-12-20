import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";

async function start() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has("state") && (params.has("code") || params.has("error"))) {
    history.replaceState(null, "", "/#gallery");
    try {
      await (await import("./atproto.js")).callback(params);
    } catch {
      history.replaceState(null, "", "/#gallery/signin-error");
    }
  }
  createRoot(document.getElementById("root")!).render(
    <Suspense
      fallback={<div className="loading-screen">Opening your track box…</div>}
    >
      <App />
    </Suspense>,
  );
}
void start();
