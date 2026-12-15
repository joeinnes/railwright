import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <Suspense fallback={<div className="loading-screen">Opening your track box…</div>}>
    <App />
  </Suspense>,
);
