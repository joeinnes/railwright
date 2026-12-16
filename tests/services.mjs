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
  await a.addInitScript(() => {
    const tools = new Map();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        registerTool(tool, options) {
          tools.set(tool.name, tool);
          options?.signal?.addEventListener("abort", () => {
            if (tools.get(tool.name) === tool) tools.delete(tool.name);
          });
        },
      },
    });
    window.invoke = (name, input) =>
      tools.get(name).execute(input, { signal: new AbortController().signal });
  });
  await a.goto(baseUrl);
  await a.waitForFunction(() =>
    document
      .querySelector('[aria-label="Layout invite link"]')
      ?.value.includes("#join="),
  );
  const edit = (input) =>
    a.evaluate((args) => window.invoke("edit_railway", args), input);
  const { scene } = await edit({
    kind: "plan",
    plan: {
      message: "Build line",
      tracks: ["straight-short", "straight-short"],
      scenery: [],
      actions: [],
    },
  });
  const stops = scene.tracks
    .sort((l, r) => l.x - r.x)
    .map(({ id }, i) => ({ pieceId: id, seconds: 8 * i }));
  await a.waitForFunction(
    () =>
      document.querySelector("canvas[data-stations]")?.dataset.pieceCount ===
      "2",
  );
  for (const [i, station] of ["Oak Street", "Park"].entries()) {
    await edit({ kind: "setOperations", id: stops[i].pieceId, station });
    await a.waitForFunction(
      (name) =>
        document
          .querySelector("canvas[data-stations]")
          ?.dataset.stations.includes(name),
      station,
    );
  }
  await edit({
    kind: "saveService",
    service: { name: "Morning Express", direction: 1, stops },
  });
  await click(a, "Services");
  await click(a, "Edit Morning Express");
  await click(a, "Save service");
  await click(a, "Close services");
  await a.reload();
  await click(a, "Services");
  await click(a, "Start Morning Express");
  await a.getByText("8 aboard").waitFor({ timeout: 45000 });
  console.log("Owner boarded");
  await click(a, "Exit cab");
  await a.locator(".gallery-link").click();
  await click(a, "Publish layout");
  await a.getByText("Published to the gallery.").waitFor();
  await b.goto(baseUrl + "#gallery");
  await b.locator(".gallery-grid a").first().click();
  await click(b, "Services");
  await click(b, "Start Morning Express");
  await b.getByLabel("Weather").selectOption("rain");
  await b.getByText("8 aboard").waitFor({ timeout: 45000 });
  console.log("Guest boarded");
  const power = b.getByLabel("Power", { exact: true });
  await power.press("ArrowRight");
  await power.press("ArrowRight");
  await b.waitForFunction(
    () => {
      const el = document.querySelector(".driver-service > div");
      return (
        el?.querySelector("strong").textContent === "Park" &&
        parseInt(el.querySelector("span").textContent) <= 14
      );
    },
    null,
    { timeout: 50000 },
  );
  await b
    .getByRole("button", { name: "Emergency", exact: true })
    .evaluate((button) => button.click());
  await b.getByTestId("service-score").waitFor({ timeout: 45000 });
  assert.match(await b.getByTestId("service-best").textContent(), /\d+/);
  await click(b, "Exit service");
  console.log(
    "WebMCP timetable, owner reload and gallery guest journey passed.",
  );
} finally {
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
