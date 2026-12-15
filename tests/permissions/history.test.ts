import { createPolicyTestApp } from "jazz-tools/testing";
import { expect, it } from "vitest";
import permissions from "../../jazz.permissions.json";
import { app } from "../../railway.js";
import { RailwayHistory, EditConflict } from "../../src/railway-history.js";
import { buildStarterLoop, getLandscapeCellId } from "../../src/track-model.js";

async function setup() {
  const server = await createPolicyTestApp(app, permissions, expect);
  const actorId = crypto.randomUUID();
  const db = server.as({
    issuer: "https://railwright.test",
    user_id: "owner",
    account_id: actorId,
    claims: {},
    authMode: "external",
  });
  const joinCode = crypto.randomUUID();
  const layout = await server.seed((tx) =>
    tx.insert(app.layouts, {
      name: "History",
      owner_id: actorId,
      join_code: joinCode,
      updated_at: 1,
    }),
  );
  const layoutId = layout.id;
  const history = new RailwayHistory({ db, layoutId, joinCode, actorId });
  return { server, db, history, layoutId, joinCode };
}

it("restores the same track IDs and refuses to reverse a changed batch", async () => {
  const { server, db, history, layoutId } = await setup();
  try {
    const tracks = app.trackPieces.where({ layoutId });
    await history.run({
      mutations: buildStarterLoop().map((placement) => ({ type: "addTrack", placement })),
    });
    const before = await db.all(tracks);
    expect(before).toHaveLength(8);
    await history.run("undo");
    expect(await db.all(tracks)).toHaveLength(0);
    await history.run("redo");
    expect(await db.all(tracks)).toEqual(expect.arrayContaining(before));
    await db.update(app.trackPieces, before[0].id, { x: 777 }).wait({ tier: "global" });
    await expect(history.run("undo")).rejects.toThrow(EditConflict);
    expect(await db.all(tracks)).toHaveLength(8);
    expect(history.canUndo).toBe(true);
  } finally {
    await server.shutdown();
  }
});

it("erases terrain and scenery together and preserves unrelated changes", async () => {
  const { server, db, history, layoutId } = await setup();
  try {
    const cell = { gridX: 0, gridY: 0 };
    const id = getLandscapeCellId(layoutId, 0, 0);
    const terrain = app.terrainCells.where({ id });
    const asset = app.landscapeAssets.where({ id });
    await history.run({
      mutations: [{ type: "upsertAsset", ...cell, kind: "tree", rotation: 90 }],
      paint: { ...cell, material: "grass" },
    });
    await history.run({
      mutations: [{ type: "removeAsset", id }],
      paint: { ...cell, material: "empty" },
    });
    expect(await db.all(asset)).toMatchObject([{ kind: "empty" }]);
    expect(await db.all(terrain)).toMatchObject([{ material: "empty" }]);
    await history.run("undo");
    expect(await db.all(asset)).toMatchObject([{ kind: "tree", rotation: 90 }]);
    const paint = { gridX: 3, gridY: 3, material: "water" };
    await history.run({ mutations: [], paint });
    expect(history.canRedo).toBe(false);
    await db.update(app.terrainCells, id, { material: "mud" }).wait({ tier: "global" });
    await history.run("undo");
    expect(await db.all(terrain)).toMatchObject([{ material: "mud" }]);
    await expect(history.run("undo")).rejects.toThrow(EditConflict);
    expect(await db.all(asset)).toMatchObject([{ kind: "tree" }]);
  } finally {
    await server.shutdown();
  }
});

it("keeps another editor’s scenery credit and blocks redo after their track change", async () => {
  const { server, db, history, layoutId, joinCode } = await setup();
  try {
    const user = crypto.randomUUID();
    const other = server.as({
      issuer: "https://railwright.test",
      user_id: "other",
      account_id: user,
      claims: {},
      authMode: "external",
    });
    await other
      .insert(app.layoutAccess, { layoutId, user_id: user, join_code: joinCode })
      .wait({ tier: "global" });
    const id = getLandscapeCellId(layoutId, 0, 0);
    await other
      .upsert(app.landscapeAssets, id, {
        layoutId,
        join_code: joinCode,
        kind: "tree",
        x: 0,
        y: 0,
        rotation: 90,
        owner_id: user,
      })
      .wait({ tier: "global" });
    await db.all(app.landscapeAssets.where({ layoutId }), { tier: "remote" });
    await history.run({
      mutations: [{ type: "upsertAsset", gridX: 0, gridY: 0, kind: "pine", rotation: 0 }],
    });
    await history.run("undo");
    expect(await db.all(app.landscapeAssets.where({ id }))).toMatchObject([
      { kind: "tree", owner_id: user },
    ]);
    const placement = { kind: "straight-long" as const, x: 0, y: 540, z: 0, rotation: 0 };
    const track = (await history.run({ mutations: [{ type: "addTrack", placement }] }))!;
    await history.run({
      mutations: [{ type: "updateTrack", placement: { ...placement, id: track, x: 108 } }],
    });
    await history.run("undo");
    await other.update(app.trackPieces, track, { y: 800 }).wait({ tier: "global" });
    await db.all(app.trackPieces.where({ layoutId }), { tier: "remote" });
    await expect(history.run("redo")).rejects.toThrow(EditConflict);
    expect(await db.all(app.trackPieces.where({ id: track }))).toMatchObject([{ x: 0, y: 800 }]);
    expect(await db.all(app.landscapeAssets.where({ id }))).toMatchObject([{ owner_id: user }]);
  } finally {
    await server.shutdown();
  }
});

it("rejects a move arriving between the undo snapshot and commit", async () => {
  const { server, db, history, layoutId, joinCode } = await setup();
  try {
    const user = crypto.randomUUID();
    const other = server.as({
      issuer: "https://railwright.test",
      user_id: "other",
      account_id: user,
      claims: {},
      authMode: "external",
    });
    await other
      .insert(app.layoutAccess, { layoutId, user_id: user, join_code: joinCode })
      .wait({ tier: "global" });
    const placement = { kind: "straight-short" as const, x: 0, y: 0, z: 0, rotation: 0 };
    const id = (await history.run({ mutations: [{ type: "addTrack", placement }] }))!;
    const tracks = app.trackPieces.where({ id });
    expect(await other.all(tracks, { tier: "remote" })).toMatchObject([{ x: 0 }]);

    const begin = db.beginSerializableTransaction.bind(db);
    db.beginSerializableTransaction = () => {
      const tx = begin();
      const read = tx.all.bind(tx);
      let count = 0;
      tx.all = async (...args) => {
        const rows = await read(...args);
        if (++count === 2) {
          await other.update(app.trackPieces, id, { x: 432 }).wait({ tier: "global" });
        }
        return rows;
      };
      return tx;
    };
    await expect(history.run("undo")).rejects.toThrow(EditConflict);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(await other.all(tracks, { tier: "remote" })).toMatchObject([{ x: 432 }]);
  } finally {
    await server.shutdown();
  }
});
