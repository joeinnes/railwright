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
  await click(a, "Build village loop");
  await a
    .locator('canvas[data-piece-count="8"][data-asset-count="3"]')
    .first()
    .waitFor();
  const invite = await a.getByLabel("Layout invite link").inputValue();
  const [layoutId, joinCode] = invite.split("#join=")[1].split(":");
  assert.ok(joinCode);
  await a.locator(".gallery-link").click();
  const did = "did:plc:ia76kvnndjutgedggx2ibrem",
    host = "https://pds.example.org";
  let state, scope, record;
  const metadata = await (
    await a.request.get(baseUrl + "oauth-client-metadata.json")
  ).json();
  for (const page of [a, b])
    await page.route("https://**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      const reply = (json) =>
        route.fulfill({
          json,
          headers: { "access-control-allow-origin": "*" },
        });
      if (url.hostname === "public.api.bsky.app") return reply({ did });
      if (url.hostname === "plc.directory")
        return reply({
          id: did,
          alsoKnownAs: ["at://alice.example.org"],
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: host,
            },
          ],
        });
      if (url.origin !== host) return route.abort();
      switch (path) {
        case "/.well-known/oauth-protected-resource":
          return reply({ resource: host, authorization_servers: [host] });
        case "/.well-known/oauth-authorization-server":
          return reply({
            issuer: host,
            authorization_endpoint: host + "/authorize",
            token_endpoint: host + "/token",
            pushed_authorization_request_endpoint: host + "/par",
            client_id_metadata_document_supported: true,
            revocation_endpoint: host + "/revoke",
          });
        case "/par": {
          const params = new URLSearchParams(req.postData());
          state = params.get("state");
          scope = params.get("scope");
          assert.equal(scope, metadata.scope);
          return reply({ request_uri: "urn:example:request", expires_in: 90 });
        }
        case "/authorize":
          return route.fulfill({
            status: 302,
            headers: {
              location:
                baseUrl +
                "#" +
                new URLSearchParams({ state, iss: host, code: "test-code" }),
            },
          });
        case "/token":
          return reply({
            access_token: "test-only",
            token_type: "DPoP",
            scope,
            sub: did,
            expires_in: 3600,
          });
        case "/revoke":
          return reply({});
        case "/xrpc/com.atproto.repo.listRecords":
          return reply({ records: record ? [record] : [] });
        case "/xrpc/com.atproto.repo.createRecord": {
          const { repo, collection, rkey, record: value } = req.postDataJSON();
          assert.equal(repo, did);
          assert.equal(collection, "hu.innes.railwright.layout");
          assert.ok(req.headers().dpop);
          assert.deepEqual(Object.keys(value).sort(), [
            "$type",
            "createdAt",
            "name",
            "scene",
          ]);
          assert.equal(JSON.parse(value.scene).pieces.length, 8);
          assert.ok(!JSON.stringify(value).includes(joinCode));
          assert.ok(!JSON.stringify(value).includes(layoutId));
          assert.ok(!JSON.stringify(value).includes(did));
          record = {
            uri: "at://" + did + "/" + collection + "/" + rkey,
            value,
          };
          return reply({ uri: record.uri });
        }
        case "/xrpc/com.atproto.repo.getRecord":
          assert.equal(req.headers().authorization, undefined);
          return record ? reply(record) : route.fulfill({ status: 404 });
        case "/xrpc/com.atproto.repo.deleteRecord":
          record = undefined;
          return reply({});
        default:
          console.log(path);
          return route.abort();
      }
    });
  await a.getByLabel("Account handle").fill("alice.example.org");
  await click(a, "Sign in with AT Protocol");
  await a.getByText(/Signed in ·/).waitFor();
  await a.reload();
  await click(a, "Share publicly on AT Protocol");
  const link = await a.getByLabel("Public layout link").inputValue();
  await b.goto(link);
  await click(b, "Start train");
  await click(b, "Stop train");
  await click(b, "Fork layout");
  await b
    .locator('canvas[data-piece-count="8"][data-asset-count="3"]')
    .first()
    .waitFor();
  await a.getByText("Your public snapshots").click();
  a.once("dialog", (dialog) => dialog.accept());
  await click(a, "Remove snapshot");
  await a.getByLabel("Public layout link").waitFor({ state: "detached" });
  await click(a, "Sign out");
  await a.getByLabel("Account handle").waitFor();
  await a.reload();
  await a.getByLabel("Account handle").waitFor();
  await b.goto(link);
  await b.getByText(/snapshot is invalid/).waitFor();
  console.log(
    "OAuth redirect, restore, public share, guest drive, fork, deletion and sign-out passed.",
  );
} finally {
  await browser.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
