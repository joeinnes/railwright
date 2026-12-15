import { createPolicyTestApp, type PolicyTestApp } from "jazz-tools/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import permissions from "../../jazz.permissions.json";
import { app } from "../../railway.js";
const issuer = "https://wooden-train-track.test";
const aliceUser = "00000000-0000-4000-8000-000000000001";
const bobUser = "00000000-0000-4000-8000-000000000002";
const carolUser = "00000000-0000-4000-8000-000000000003";
const aliceSession = {
  issuer,
  user_id: "alice",
  account_id: aliceUser,
  claims: {},
  authMode: "external" as const,
};
const bobSession = {
  issuer,
  user_id: "bob",
  account_id: bobUser,
  claims: {},
  authMode: "external" as const,
};
const carolSession = {
  issuer,
  user_id: "carol",
  account_id: carolUser,
  claims: {},
  authMode: "external" as const,
};

let testApp: PolicyTestApp;

beforeEach(async () => {
  testApp = await createPolicyTestApp(app, permissions, expect);
});

afterEach(async () => {
  await testApp?.shutdown();
});

describe("collaborative layout permissions", () => {
  it("keeps a saved layout accessible to its account owner", async () => {
    const layout = await testApp.seed((db) =>
      db.insert(app.layouts, {
        name: "Saved railway",
        owner_id: aliceUser,
        join_code: "saved-123",
        updated_at: 1,
      }),
    );
    const alice = testApp.as(aliceSession);

    await expect(alice.all(app.layouts.where({ id: layout.id }))).resolves.toHaveLength(1);
    await expect(
      alice.update(app.layouts, layout.id, { name: "Saved railway, edited" }).wait({
        tier: "global",
      }),
    ).resolves.toBeUndefined();
    await expect(alice.all(app.layouts.where({ id: layout.id }))).resolves.toMatchObject([
      { name: "Saved railway, edited", owner_id: aliceUser },
    ]);
  });

  it("keeps track private until a valid invite grants access through the layout relation", async () => {
    const layout = await testApp.seed((db) =>
      db.insert(app.layouts, {
        name: "Private railway",
        owner_id: aliceUser,
        join_code: "relation-123",
        updated_at: 1,
      }),
    );
    const alice = testApp.as(aliceSession);
    const trackWrite = alice.insert(app.trackPieces, {
      layoutId: layout.id,
      join_code: "relation-123",
      kind: "straight-long",
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      owner_id: aliceUser,
    });
    await trackWrite.wait({ tier: "global" });
    const track = trackWrite.value;
    await expect(alice.all(app.trackPieces.where({ id: track.id }))).resolves.toMatchObject([
      { id: track.id, owner_id: aliceUser },
    ]);

    const bob = testApp.as(bobSession);
    await expect(bob.all(app.trackPieces.where({ id: track.id }))).resolves.toEqual([]);
    await bob.expectDenied((db) =>
      db.insert(app.layoutAccess, {
        layoutId: layout.id,
        user_id: bobUser,
        join_code: "wrong-code",
      }),
    );
    await expect(bob.all(app.trackPieces.where({ id: track.id }))).resolves.toEqual([]);

    await bob
      .insert(app.layoutAccess, {
        layoutId: layout.id,
        user_id: bobUser,
        join_code: "relation-123",
      })
      .wait({ tier: "global" });
    await expect(bob.all(app.trackPieces.where({ id: track.id }))).resolves.toMatchObject([
      { id: track.id, owner_id: aliceUser },
    ]);
    await bob.update(app.trackPieces, track.id, { x: 108 }).wait({ tier: "global" });
    await expect(alice.all(app.trackPieces.where({ id: track.id }))).resolves.toMatchObject([
      { id: track.id, x: 108 },
    ]);
  });

  it("lets members edit shared track while each person controls only their own train", async () => {
    const layout = await testApp.seed((db) =>
      db.insert(app.layouts, {
        name: "Shared railway",
        owner_id: aliceUser,
        join_code: "invite-123",
        updated_at: 1,
      }),
    );
    await testApp.seed((db) =>
      db.insert(app.layoutAccess, {
        layoutId: layout.id,
        user_id: bobUser,
        join_code: "invite-123",
      }),
    );
    await testApp.seed((db) =>
      db.insert(app.layoutAccess, {
        layoutId: layout.id,
        user_id: aliceUser,
        join_code: "invite-123",
      }),
    );
    await testApp.seed((db) =>
      db.insert(app.layoutMembers, {
        layoutId: layout.id,
        user_id: bobUser,
        join_code: "invite-123",
      }),
    );
    await testApp.seed((db) =>
      db.insert(app.layoutMembers, {
        layoutId: layout.id,
        user_id: aliceUser,
        join_code: "invite-123",
      }),
    );
    const track = await testApp.seed((db) =>
      db.insert(app.trackPieces, {
        join_code: "invite-123",
        layoutId: layout.id,
        kind: "straight-long",
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        owner_id: aliceUser,
      }),
    );
    const aliceTrain = await testApp.seed((db) =>
      db.insert(app.trains, {
        layoutId: layout.id,
        join_code: "invite-123",
        track_piece_id: track.id,
        path_index: 0,
        progress: 500,
        direction: 1,
        owner_id: aliceUser,
      }),
    );
    const bobTrain = await testApp.seed((db) =>
      db.insert(app.trains, {
        layoutId: layout.id,
        join_code: "invite-123",
        track_piece_id: track.id,
        path_index: 0,
        progress: 500,
        direction: 1,
        owner_id: bobUser,
      }),
    );
    const terrain = await testApp.seed((db) =>
      db.insert(app.terrainCells, {
        join_code: "invite-123",
        layoutId: layout.id,
        grid_x: 0,
        grid_y: 0,
        material: "grass",
        owner_id: aliceUser,
      }),
    );
    const asset = await testApp.seed((db) =>
      db.insert(app.landscapeAssets, {
        join_code: "invite-123",
        layoutId: layout.id,
        kind: "tree",
        x: 108,
        y: 0,
        rotation: 0,
        owner_id: aliceUser,
      }),
    );

    const bob = testApp.as(bobSession);
    const carol = testApp.as(carolSession);

    await expect(bob.all(app.layoutMembers.where({ layoutId: layout.id }))).resolves.toHaveLength(
      2,
    );
    await expect(carol.all(app.layoutMembers.where({ layoutId: layout.id }))).resolves.toEqual([]);
    await bob.expectDenied((db) => db.update(app.layouts, layout.id, { updated_at: 2 }));
    await expect(bob.all(app.trackPieces.where({ id: track.id }))).resolves.toHaveLength(1);
    bob.expectAllowed((db) => db.update(app.trackPieces, track.id, { x: 108 }));
    await bob.expectDenied((db) => db.update(app.trackPieces, track.id, { z: -48 }));
    await bob.expectDenied((db) =>
      db.insert(app.trackPieces, {
        join_code: "invite-123",
        layoutId: layout.id,
        kind: "ascending",
        x: 0,
        y: 0,
        z: -48,
        rotation: 0,
        owner_id: bobUser,
      }),
    );
    const alice = testApp.as(aliceSession);
    const piece = app.trackPieces.where({ id: track.id });
    const before = await alice.all(piece, { tier: "remote" });
    expect(before).toHaveLength(1);
    await carol.expectDenied((db) => db.update(app.trackPieces, track.id, { x: 216 }));
    await expect(carol.all(piece, { tier: "remote" })).resolves.toEqual([]);
    await expect(alice.all(piece, { tier: "remote" })).resolves.toEqual(before);

    await expect(bob.all(app.trains.where({ layoutId: layout.id }))).resolves.toHaveLength(2);
    bob.expectAllowed((db) => db.update(app.trains, bobTrain.id, { progress: 750 }));
    await bob.expectDenied((db) => db.delete(app.trains, aliceTrain.id));

    await expect(bob.all(app.terrainCells.where({ id: terrain.id }))).resolves.toHaveLength(1);
    bob.expectAllowed((db) => db.update(app.terrainCells, terrain.id, { material: "water" }));
    await carol.expectDenied((db) => db.delete(app.terrainCells, terrain.id));
    await expect(carol.all(app.terrainCells.where({ id: terrain.id }))).resolves.toEqual([]);

    await expect(bob.all(app.landscapeAssets.where({ id: asset.id }))).resolves.toHaveLength(1);
    bob.expectAllowed((db) => db.update(app.landscapeAssets, asset.id, { x: 216 }));
    await carol.expectDenied((db) => db.delete(app.landscapeAssets, asset.id));
    await expect(carol.all(app.landscapeAssets.where({ id: asset.id }))).resolves.toEqual([]);
  });

  it("lets a signed-in invitee join with the layout code", async () => {
    const layout = await testApp.seed((db) =>
      db.insert(app.layouts, {
        name: "Invite railway",
        owner_id: aliceUser,
        join_code: "invite-456",
        updated_at: 1,
      }),
    );
    const bob = testApp.as(bobSession);

    await expect(bob.all(app.layouts.where({ id: layout.id }))).resolves.toEqual([]);
    const access = bob.insert(app.layoutAccess, {
      layoutId: layout.id,
      user_id: bobUser,
      join_code: "invite-456",
    });
    await expect(access.wait({ tier: "global" })).resolves.toBeDefined();
    await expect(bob.all(app.layouts.where({ id: layout.id }))).resolves.toHaveLength(1);
    await expect(
      bob
        .insert(app.layoutMembers, {
          join_code: "invite-456",
          layoutId: layout.id,
          user_id: bobUser,
          display_name: "Bob",
        })
        .wait({ tier: "global" }),
    ).resolves.toBeDefined();
  });
});
