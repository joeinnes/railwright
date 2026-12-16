import assert from "node:assert/strict";

import { mkdtemp, rm } from "node:fs/promises";

import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { railwayServer } from "../jazz.server.ts";
import { chromium } from "playwright";
import { createServer } from "vite";

const cacheDir = await mkdtemp(join("node_modules", ".railwright-sharing-"));

const vite = await createServer({
  cacheDir,
  optimizeDeps: { exclude: ["jazz-wasm"] },
  configFile: false,
  plugins: [react(), railwayServer()],
  server: { host: "127.0.0.1", port: 0 },
});
await vite.listen();
const baseUrl = vite.resolvedUrls.local[0];
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const ownerContext = await browser.newContext();
const collaboratorContext = await browser.newContext();
try {
  const a = await ownerContext.newPage(),
    b = await collaboratorContext.newPage();
  for (const p of [a, b]) {
    p.setDefaultTimeout(30000);
    p.on("pageerror", (e) => console.log(e.message));
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  await a.goto(baseUrl);
  const scene = (page, count) =>
    page.locator('canvas[data-signals="' + count + '"]');
  const station = (page, name) =>
    page.waitForFunction(
      (expected) =>
        document.querySelector("canvas[data-stations]")?.dataset.stations ===
        JSON.stringify(expected),
      name ? [name] : [],
    );
  await a.waitForFunction(() =>
    document
      .querySelector('[aria-label="Layout invite link"]')
      ?.value.includes("#join="),
  );
  await b.goto(await a.getByLabel("Layout invite link").inputValue());
  await b
    .getByTestId("layout-tab")
    .filter({ hasText: "First railway" })
    .waitFor();
  await click(a, "Add Long straight track");
  await click(a, "Block signal");
  await scene(b, 1).waitFor();
  await click(a, "Station");
  await a.getByLabel("Station name").fill("Oak Street");
  await click(a, "Save station");
  await station(b, "Oak Street");
  await click(a, "Undo");
  await station(b, "");
  await click(a, "Redo");
  await station(b, "Oak Street");
  await b.reload();
  await station(b, "Oak Street");
  await scene(b, 1).waitFor();
  await click(a, "Place train");
  await click(a, "Block signal");
  await scene(b, 0).waitFor();
  await click(a, "Add Long straight track");
  await a.locator('canvas[data-signals="0"][data-piece-count="2"]').waitFor();
  await click(a, "Block signal");
  await scene(b, 1).waitFor();
  await click(b, "Add Long straight track");
  await b.locator('canvas[data-signals="1"][data-piece-count="3"]').waitFor();
  await b.locator(".station-trigger").waitFor();
  await click(b, "Place train");
  await click(a, "Ride along");
  await click(a, "Driver mode");
  await a.locator('.driver-signal[data-aspect="red"]').waitFor();
  await a.getByText("8 aboard").waitFor({ timeout: 45000 });
  await a.getByLabel("Power", { exact: true }).press("End");
  await a.getByText("Held at red").first().waitFor({ timeout: 45000 });
  await click(b, "Block signal");
  await scene(a, 2).waitFor();
  await click(b, "Add Long straight track");
  await b.locator('canvas[data-signals="2"][data-piece-count="4"]').waitFor();
  await b
    .locator('[aria-label="Block signal"][aria-pressed="false"]')
    .waitFor();
  await click(b, "Place train");
  await a.locator('.driver-signal[data-aspect="amber"]').waitFor();
  await click(a, "Exit cab");
  await click(a, "Plan view");
  await a.locator(".gallery-link").click();
  await click(a, "Publish layout");
  await a.getByText("Published to the gallery.").waitFor();
  await b.locator(".gallery-link").click();
  await b.locator(".gallery-grid a").first().click();
  await click(b, "Fork layout");
  await b.waitForFunction(() =>
    document
      .querySelector("[data-testid=layout-tab].active")
      ?.textContent.includes("Copy of"),
  );
  await station(b, "Oak Street");
  await scene(b, 2).waitFor();
  console.log(
    "Boarding, red stop, amber release, sync, undo/redo, reload and gallery fork passed.",
  );
} finally {
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
