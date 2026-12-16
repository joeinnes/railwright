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
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => console.log(e.message));
  }
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  await a.goto(baseUrl);
  await click(a, "Build village loop");
  await a.locator('canvas[data-piece-count="8"][data-asset-count="3"]').first().waitFor();
  await a.locator(".gallery-link").click();
  await click(a, "Publish layout");
  await a.getByText("Published to the gallery.").waitFor();
  await click(a, "Update edition");
  await a.getByText("Published to the gallery.").waitFor();
  await b.setViewportSize({ width: 390, height: 844 });
  await b.goto(baseUrl + "#gallery");
  await b.locator(".gallery-grid a").first().waitFor();
  assert.equal(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await b.locator(".gallery-grid a").first().click();
  await click(b, "Start train");
  await click(b, "Ride along");
  await click(b, "Plan view");
  await click(b, "Stop train");
  await click(b, "Fork layout");
  await b.locator('canvas[data-piece-count="8"][data-asset-count="3"]').first().waitFor();
  assert.equal(
    (await b.locator("[data-testid=layout-tab].active").textContent()).includes(
      "Copy of First railway",
    ),
    true,
  );
  await a.locator(".gallery-grid a").first().click();
  await a.getByText(/0 public forks/).waitFor();
  await b.locator(".gallery-link").click();
  await click(b, "Publish layout");
  await a.getByText(/1 public fork/).waitFor();
  await a.getByText("Railwright / Gallery").click();
  await click(a, "Unpublish");
  await a.getByText("Removed from the gallery.").waitFor();
  await b.waitForFunction(
    () =>
      document.querySelectorAll(".gallery-grid a").length === 1 &&
      document.querySelector(".gallery-grid a").textContent.includes("Copy of"),
  );
  console.log("Public play, fork, count and unpublish passed.");
} finally {
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
