import assert from "node:assert/strict";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";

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

let proxy;
try {
  let hold = false;
  const queue = [];
  function release() {
    hold = false;
    for (const send of queue.splice(0)) send();
  }

  proxy = net.createServer((client) => {
    const backend = net.createConnection(+new URL(baseUrl).port, "127.0.0.1");
    client.pipe(backend);
    backend.on("data", (buf) => (hold ? queue.push(() => client.write(buf)) : client.write(buf)));
    backend.on("error", () => client.destroy());
    client.on("error", () => backend.destroy());
    client.on("close", () => backend.destroy());
    backend.on("close", () => client.destroy());
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  proxy.unref();
  const proxyUrl = "http://127.0.0.1:" + proxy.address().port + "/";
  const owner = await ownerContext.newPage();
  owner.on("pageerror", (error) => console.error(`owner: ${error.message}`));

  await owner.goto(proxyUrl);
  await owner.locator('[data-testid="planner"]').waitFor();
  const invite = owner.locator('[aria-label="Layout invite link"]');
  await invite.waitFor();
  await owner.waitForFunction(() =>
    document.querySelector('[aria-label="Layout invite link"]')?.value.includes("#join="),
  );
  const inviteUrl = await invite.inputValue();
  assert.match(inviteUrl, /#join=/);

  const collaborator = await collaboratorContext.newPage();
  collaborator.on("pageerror", (error) => console.error(`collaborator: ${error.message}`));
  await collaborator.goto(inviteUrl.replace(proxyUrl, baseUrl));
  await collaborator.getByTestId("layout-tab").filter({ hasText: "First railway" }).waitFor();

  await owner.locator('[aria-label="Add Short straight track"]').click();

  await owner
    .locator('canvas[aria-label="Track layout controls"][data-piece-count="1"]')
    .waitFor({ timeout: 8_000 });
  await collaborator
    .locator('canvas[aria-label="Track layout controls"][data-piece-count="1"]')
    .waitFor();

  const undo = owner.getByRole("button", { name: "Undo", exact: true });
  const redo = owner.getByRole("button", { name: "Redo", exact: true });
  const pending = owner.getByText(/Waiting for the server to confirm/);
  const alert = owner.locator(".save-error[role=alert]");
  const add = owner.getByLabel("Add Short straight track");
  const count = (page, n) => page.locator(`canvas[data-piece-count="${n}"]`).first().waitFor();
  const position = (page, x) =>
    page.waitForFunction(
      (x) => JSON.parse(document.querySelector("canvas").dataset.piecePlacements)[0]?.x === x,
      x,
    );
  const move = (x) =>
    collaborator.evaluate(async (x) => {
      const { app } = await import("/railway.ts");
      const id = JSON.parse(document.querySelector("canvas").dataset.piecePlacements)[0].id;
      await window.jazzClient.db
        .update(app.trackPieces, id, { x })
        .wait({ tier: "global", timeoutMs: 8000 });
    }, x);
  async function conflict(x) {
    await alert.filter({ hasText: "conflicts with a newer change" }).waitFor();
    for (const page of [owner, collaborator]) {
      await count(page, 1);
      await position(page, x);
    }
    assert.ok(await undo.isEnabled());
    assert.ok(await redo.isDisabled());
    await alert.getByText("Dismiss").click();
    await alert.waitFor({ state: "hidden" });
  }

  await collaborator.getByLabel("Place train").click();
  await owner.waitForFunction(() => document.querySelector("canvas").dataset.trainCount === "1");
  // Delay only responses to the owner. A stale outgoing delete could still reach Jazz.
  hold = true;
  await move(432);
  await position(collaborator, 432);
  await position(owner, 0);
  for (let tries = 0; tries < 100 && !queue.length; tries++) await delay(20);
  assert.ok(queue.length > 0, "no incoming data was withheld");
  await undo.click();
  await pending.waitFor();
  assert.ok(await undo.isDisabled());
  release();
  await conflict(432);
  console.log("Delayed undo preserved the acknowledged move");
  await undo.click();
  await conflict(432);
  console.log("Synced control passed");

  // Intercept the commit boundary, after all transaction reads and staging.
  async function interceptCommit(callback) {
    await owner.exposeFunction(callback.name, callback);
    await owner.evaluate((name) => {
      const db = window.jazzClient.db;
      const begin = db.beginSerializableTransaction;
      db.beginSerializableTransaction = function () {
        db.beginSerializableTransaction = begin;
        const tx = begin.call(db);
        const commit = tx.commit.bind(tx);
        tx.commit = async () => {
          await window[name]();
          return commit();
        };
        return tx;
      };
    }, callback.name);
  }
  // Restore the expected value so replay reaches commit, not the early conflict check.
  await move(0);
  await position(owner, 0);
  await interceptCommit(async function moveBeforeCommit() {
    await move(648);
  });
  await undo.click();
  await conflict(648);
  console.log("Authority rejected a concurrent move during undo");

  // No response before submission. The timeout must free the local queue.
  hold = true;
  await undo.click();
  await pending.waitFor();
  await alert.filter({ hasText: "Nothing was submitted" }).waitFor({ timeout: 15000 });
  assert.ok(await undo.isEnabled());
  await alert.getByText("Dismiss").click();
  await alert.waitFor({ state: "hidden" });
  release();
  await owner.evaluate(() => window.jazzClient.db.disconnect());
  await undo.click();
  await alert.filter({ hasText: "need a connection" }).waitFor();
  await alert.getByText("Dismiss").click();
  await add.click();
  await count(owner, 2);
  await count(collaborator, 1);
  await owner.evaluate(() => window.jazzClient.db.reconnect());
  await count(collaborator, 2);
  console.log("Local edits resumed before connectivity recovered");

  // Lose the acknowledgement after submission. The collaborator observes the
  // commit while the owner is still waiting. Extra clicks must never queue.
  await interceptCommit(async function delayAck() {
    hold = true;
  });
  await undo.click();
  await count(collaborator, 1);
  await pending.waitFor();
  assert.ok(await undo.isDisabled());
  assert.ok(await redo.isDisabled());
  await owner.evaluate(() => window.jazzClient.db.disconnect());
  await owner.keyboard.press("Control+z");
  await add.click();
  await alert.filter({ hasText: "wasn’t applied" }).waitFor();
  await alert.getByText("Dismiss").click();
  await alert.waitFor({ state: "hidden" });
  release();
  assert.ok(await pending.isVisible());
  await owner.evaluate(() => window.jazzClient.db.reconnect());
  await pending.waitFor({ state: "hidden" });
  await count(owner, 1);
  assert.ok(await redo.isEnabled());
  await redo.click();
  await count(collaborator, 2);
  await count(owner, 2);
  await pending.waitFor({ state: "hidden" });
  assert.ok(await redo.isDisabled());
  assert.ok(await undo.isEnabled());
  assert.ok(await alert.isHidden());
  console.log("Lost acknowledgement recovered once, with no delayed clicks");
} finally {
  proxy?.close();
  await ownerContext.close();
  await collaboratorContext.close();
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
