import assert from "node:assert/strict";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { railwayServer } from "../jazz.server.ts";
import { chromium } from "playwright";
import { createServer } from "vite";

const cacheDir = await mkdtemp(join(tmpdir(), "wooden-train-sharing-"));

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

async function captureNextInsert(page) {
  await page.evaluate(() => {
    window.sharingWrite = undefined;
    const db = window.jazzClient.db;
    const insert = db.insert;
    db.insert = function (...args) {
      window.sharingWrite = insert.apply(db, args);
      db.insert = insert;
      return window.sharingWrite;
    };
  });
}

async function captureNextUpdate(page) {
  await page.evaluate(() => {
    window.sharingWrite = undefined;
    const db = window.jazzClient.db;
    const update = db.update;
    db.update = function (...args) {
      window.sharingWrite = update.apply(db, args);
      db.update = update;
      return window.sharingWrite;
    };
  });
}

async function captureNextTransaction(page) {
  await page.evaluate(() => {
    window.sharingWrite = undefined;
    const db = window.jazzClient.db;
    const beginTransaction = db.beginTransaction;
    db.beginTransaction = function (...args) {
      const transaction = beginTransaction.apply(db, args);
      const commit = transaction.commit;
      transaction.commit = async function (...commitArgs) {
        window.sharingWrite = await commit.apply(transaction, commitArgs);
        transaction.commit = commit;
        return window.sharingWrite;
      };
      db.beginTransaction = beginTransaction;
      return transaction;
    };
  });
}

async function waitForCapturedWrite(page) {
  await page.waitForFunction(() => window.sharingWrite !== undefined);
  await page.evaluate(async () => {
    await Promise.race([
      window.sharingWrite.wait({ tier: "global" }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Jazz write did not reach Core")), 8_000),
      ),
    ]);
  });
}

try {
  const owner = await ownerContext.newPage();
  owner.on("pageerror", (error) => console.error(`owner: ${error.message}`));
  await owner.goto(baseUrl);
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
  await collaborator.goto(inviteUrl);
  await collaborator.getByTestId("layout-tab").filter({ hasText: "First railway" }).waitFor();
  await captureNextTransaction(owner);
  await owner.locator('[aria-label="Add Short straight track"]').click();
  await waitForCapturedWrite(owner);
  await owner
    .locator('canvas[aria-label="Track layout controls"][data-piece-count="1"]')
    .waitFor({ timeout: 8_000 });
  await collaborator
    .locator('canvas[aria-label="Track layout controls"][data-piece-count="1"]')
    .waitFor();
  await captureNextTransaction(collaborator);
  await collaborator.locator('[aria-label="Add Long straight track"]').click();
  await waitForCapturedWrite(collaborator);
  await collaborator
    .locator('canvas[aria-label="Track layout controls"][data-piece-count="2"]')
    .waitFor();
  await owner.locator('canvas[aria-label="Track layout controls"][data-piece-count="2"]').waitFor();

  await collaborator.getByTestId("track-category").filter({ hasText: "Curves" }).click();
  await captureNextTransaction(collaborator);
  await collaborator.locator('[aria-label="Add Short curve track"]').click();
  await waitForCapturedWrite(collaborator);
  await owner.locator('canvas[aria-label="Track layout controls"][data-piece-count="3"]').waitFor();

  await captureNextInsert(collaborator);
  await collaborator.getByRole("button", { name: "Place train" }).click();
  await waitForCapturedWrite(collaborator);
  await owner.locator('canvas[aria-label="Track layout controls"][data-train-count="1"]').waitFor();

  await collaborator.getByRole("button", { name: "Ride along" }).click();
  await captureNextUpdate(collaborator);
  await collaborator.getByLabel("Train throttle").fill("1");
  await waitForCapturedWrite(collaborator);
  await collaborator
    .locator('canvas[aria-label="3D track layout scene"][data-train-speed="1"]')
    .waitFor();
  await owner
    .locator('canvas[aria-label="3D track layout scene"][data-remote-train-speed="1"]')
    .waitFor();
  await owner.waitForFunction(
    () => document.querySelector("canvas")?.dataset.remoteTrainProgress !== undefined,
  );
  const remoteProgress = await owner
    .locator('canvas[aria-label="3D track layout scene"]')
    .getAttribute("data-remote-train-progress");
  await owner.waitForFunction(
    (progress) => document.querySelector("canvas")?.dataset.remoteTrainProgress !== progress,
    remoteProgress,
  );

  await captureNextUpdate(collaborator);
  await collaborator.getByLabel("Train throttle").fill("0");
  await waitForCapturedWrite(collaborator);
  await captureNextUpdate(collaborator);
  await collaborator.getByLabel("Train throttle").fill("3");
  await waitForCapturedWrite(collaborator);
  await collaborator
    .locator('canvas[aria-label="3D track layout scene"][data-train-failure="derailed"]')
    .waitFor();
  await owner
    .locator('canvas[aria-label="3D track layout scene"][data-remote-train-derailed="true"]')
    .waitFor();
} finally {
  await ownerContext.close();
  await collaboratorContext.close();
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
