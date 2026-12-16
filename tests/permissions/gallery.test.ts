import { createPolicyTestApp } from "jazz-tools/testing";
import { expect, it } from "vitest";
import permissions from "../../jazz.permissions.json";
import { publish, fork, decodeScene, readServices } from "../../src/gallery.js";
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
      terrain: [{ id: "terrain", gridX: 0, gridY: 0, material: "grass" as const }],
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
      { material: "grass", owner_id: guest },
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
    // Republishing an old layout adds a timetable without exposing private IDs.
    const pieces = ["West", "East"].map((station, i) => ({
      id: crypto.randomUUID(),
      kind: "straight-long" as const,
      x: i * 216,
      y: 0,
      z: 0,
      rotation: 0,
      station,
    }));
    const service = {
      id: crypto.randomUUID(),
      name: "Local",
      direction: 1 as const,
      stops: pieces.map(({ id }, i) => ({ pieceId: id, seconds: i * 45 })),
    };
    await publish(a, layout, { pieces, assets: [], terrain: [], services: [service] });
    const [edition] = await b.all(app.editions, remote);
    for (const privateId of [service.id, ...pieces.map((p) => p.id), owner, id, "secret"]) {
      expect(edition.scene).not.toContain(privateId);
    }
    const decoded = decodeScene(edition.scene, [], []);
    expect(decoded.services).toEqual([
      {
        id: "0",
        name: "Local",
        direction: 1,
        stops: [
          { pieceId: "0", seconds: 0 },
          { pieceId: "1", seconds: 45 },
        ],
      },
    ]);
    const forkId = await fork(b, guest, id, "Local", decoded);
    const [saved] = await b.all(app.layouts.where({ id: forkId }), remote);
    const tracks = await b.all(app.trackPieces.where({ layoutId: forkId }), remote);
    const [schedule] = readServices(saved.services);
    expect(schedule.id).not.toBe(service.id);
    expect(schedule.id).not.toBe("0");
    expect(schedule).toEqual({
      id: schedule.id,
      name: service.name,
      direction: 1,
      stops: pieces.map(({ station }, i) => ({
        pieceId: tracks.find((p) => p.station === station)!.id,
        seconds: i * 45,
      })),
    });
    await a.update(app.layouts, id, { public: false }).wait(global);
    expect(await b.all(app.gallery, remote)).toEqual([]);
    expect(await b.all(app.editions, remote)).toEqual([]);
    expect(await b.all(app.trackPieces.where({ layoutId: copy }), remote)).toHaveLength(8);
  } finally {
    await server.shutdown();
  }
});
