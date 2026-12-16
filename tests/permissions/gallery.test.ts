import { createPolicyTestApp } from "jazz-tools/testing";
import { expect, it } from "vitest";
import permissions from "../../jazz.permissions.json";
import { publish, fork } from "../../src/gallery.js";
import { buildStarterLoop } from "../../src/track-model.js";
import { app } from "../../railway.js";

it("shares only the published edition and can fork from a different account", async () => {
  const server = await createPolicyTestApp(app, permissions, expect);
  const owner = crypto.randomUUID(),
    guest = crypto.randomUUID();
  const client = (id: string) =>
    server.as({
      issuer: "https://railwright.test",
      user_id: id,
      account_id: id,
      claims: {},
      authMode: "external",
    });
  const a = client(owner),
    b = client(guest);
  const id = crypto.randomUUID();
  const global = { tier: "global" as const },
    remote = { tier: "remote" as const };
  try {
    await a
      .insert(
        app.layouts,
        { name: "A", owner_id: owner, join_code: "secret", updated_at: 1 },
        { id },
      )
      .wait(global);
    const layout = (await a.all(app.layouts, remote))[0];
    const scene = {
      pieces: buildStarterLoop().map((p, i) => ({ ...p, id: String(i) })),
      assets: [],
      terrain: [{id:"terrain", gridX:0, gridY:0, material:"grass" as const}],
    };
    await publish(a, layout, scene);
    expect(await b.all(app.layouts, remote)).toEqual([]);
    expect(await b.all(app.gallery, remote)).toHaveLength(1);
    expect(await b.all(app.editions, remote)).toHaveLength(1);
    await b.expectDenied((db) => db.update(app.gallery, id, { name: "Hijacked" }));
    await b.expectDenied((db) => db.update(app.editions, id, { scene: "{}" }));
    await b.expectDenied((db) => db.update(app.layouts, id, { public: false }));
    expect((await a.all(app.gallery, remote))[0].name).toBe("A");
    const copy = await fork(b, guest, id, "A", scene);
    expect(await b.all(app.trackPieces.where({ layoutId: copy }), remote)).toHaveLength(8);
    expect(await b.all(app.terrainCells.where({ layoutId: copy }), remote)).toMatchObject([
      { material: "grass", owner_id: guest }
    ]);
    expect(await a.all(app.layouts.where({ id: copy }), remote)).toEqual([]);
    expect((await b.all(app.layouts.where({ id: copy }), remote))[0]).toMatchObject({
      owner_id: guest,
      public: false,
      forked_from: id,
      join_code: expect.not.stringMatching(/^secret$/),
    });
    await publish(a, { ...layout, name: "Revised" }, scene);
    expect(await b.all(app.gallery, remote)).toMatchObject([{ name: "Revised" }]);
    await a.update(app.layouts, id, { public: false }).wait(global);
    expect(await b.all(app.gallery, remote)).toEqual([]);
    expect(await b.all(app.editions, remote)).toEqual([]);
    expect(await b.all(app.trackPieces.where({ layoutId: copy }), remote)).toHaveLength(8);
  } finally {
    await server.shutdown();
  }
});
